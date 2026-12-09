import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { eq } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import { db, isDatabaseConfigured } from '../db/index.ts';
import { auditLogs, riskProfiles, users } from '../db/schema.ts';

export interface AppUser {
  uid: string;
  email: string;
  displayName: string | null;
  role: 'admin' | 'analyst' | 'viewer';
  subscriptionTier: 'research' | 'professional' | 'institutional';
  tradingMode: 'analysis_only' | 'paper_trading';
}

export interface AuthRequest extends Request {
  decodedToken?: DecodedIdToken;
  appUser?: AppUser;
}

const DEFAULT_ADMIN_EMAILS = ['egbosionuanthonia@gmail.com'];

function isAdminEmail(email: string): boolean {
  const configured = (process.env.ADMIN_EMAILS ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const all = new Set([...DEFAULT_ADMIN_EMAILS, ...configured]);
  return all.has(email.toLowerCase());
}

export function hashIp(ip: string | undefined): string {
  if (!ip) return 'unknown';
  return crypto.createHash('sha256').update(ip).digest('hex').slice(0, 16);
}

export async function getOrCreateUser(decoded: DecodedIdToken): Promise<AppUser> {
  const email = decoded.email ?? `${decoded.uid}@user.local`;
  const displayName = decoded.name ?? null;
  const assignedRole: AppUser['role'] = isAdminEmail(email) ? 'admin' : 'analyst';

  if (!isDatabaseConfigured()) {
    return {
      uid: decoded.uid,
      email,
      displayName,
      role: assignedRole,
      subscriptionTier: 'research',
      tradingMode: 'analysis_only',
    };
  }

  try {
    const existing = await db.select().from(users).where(eq(users.uid, decoded.uid)).limit(1);
    if (existing.length > 0) {
      const row = existing[0];
      const nextRole = isAdminEmail(email) ? 'admin' : (row.role as AppUser['role']);
      if (row.email !== email || row.displayName !== displayName || row.role !== nextRole) {
        const updated = await db
          .update(users)
          .set({ email, displayName, role: nextRole, updatedAt: new Date() })
          .where(eq(users.uid, decoded.uid))
          .returning();
        const u = updated[0];
        return {
          uid: u.uid,
          email: u.email,
          displayName: u.displayName,
          role: u.role as AppUser['role'],
          subscriptionTier: u.subscriptionTier as AppUser['subscriptionTier'],
          tradingMode: u.tradingMode as AppUser['tradingMode'],
        };
      }
      return {
        uid: row.uid,
        email: row.email,
        displayName: row.displayName,
        role: row.role as AppUser['role'],
        subscriptionTier: row.subscriptionTier as AppUser['subscriptionTier'],
        tradingMode: row.tradingMode as AppUser['tradingMode'],
      };
    }

    const inserted = await db
      .insert(users)
      .values({
        uid: decoded.uid,
        email,
        displayName,
        role: assignedRole,
        subscriptionTier: 'research',
        tradingMode: 'analysis_only',
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: { email, displayName, updatedAt: new Date() },
      })
      .returning();

    await db
      .insert(riskProfiles)
      .values({ userUid: decoded.uid, riskPerTradePct: 0.5 })
      .onConflictDoNothing();

    const u = inserted[0];
    return {
      uid: u.uid,
      email: u.email,
      displayName: u.displayName,
      role: u.role as AppUser['role'],
      subscriptionTier: u.subscriptionTier as AppUser['subscriptionTier'],
      tradingMode: u.tradingMode as AppUser['tradingMode'],
    };
  } catch (err) {
    console.error('Database user upsert failed:', err);
    throw new Error('Failed to synchronize user profile.', { cause: err });
  }
}

export async function optionalAuth(req: AuthRequest, _res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    return next();
  }
  const token = header.slice(7).trim();
  if (!token) return next();
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    req.decodedToken = decoded;
    req.appUser = await getOrCreateUser(decoded);
  } catch {
    // Proceed unauthenticated for optional routes
  }
  next();
}

export async function requireAuth(req: AuthRequest, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Authentication required. Please sign in with Google.' });
  }
  const token = header.slice(7).trim();
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    req.decodedToken = decoded;
    req.appUser = await getOrCreateUser(decoded);
    next();
  } catch (err) {
    console.error('Firebase token verification error:', err);
    return res.status(401).json({ error: 'Invalid or expired authentication token.' });
  }
}

export function requireRole(...allowed: Array<AppUser['role']>) {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.appUser) {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    if (!allowed.includes(req.appUser.role)) {
      return res.status(403).json({
        error: `Insufficient permissions. Required role: ${allowed.join(' or ')}.`,
      });
    }
    next();
  };
}

export async function recordAuditLog(params: {
  req?: AuthRequest;
  action: string;
  resource: string;
  status?: 'ok' | 'denied' | 'error';
  details?: Record<string, unknown>;
}) {
  if (!isDatabaseConfigured()) return;
  try {
    await db.insert(auditLogs).values({
      userUid: params.req?.appUser?.uid ?? null,
      userEmail: params.req?.appUser?.email ?? null,
      action: params.action,
      resource: params.resource,
      status: params.status ?? 'ok',
      details: params.details ?? {},
      ipHash: hashIp(params.req?.ip),
    });
  } catch (err) {
    console.error('Audit log insert failed:', err);
  }
}
