import { createRemoteJWKSet, jwtVerify } from "jose";

const issuer = "http://localhost:8080/realms/saas-platform";

const jwks = createRemoteJWKSet(
  new URL(`${issuer}/protocol/openid-connect/certs`)
);

export type AuthUser = {
  sub: string;
  email?: string;
  tenantId: string;
  roles: string[];
};

export async function verifyAccessToken(token: string): Promise<AuthUser> {
  const result = await jwtVerify(token, jwks, {
    issuer,
    audience: "saas-bff"
  });

  const payload = result.payload as any;

  const roles: string[] = payload.realm_access?.roles ?? [];

  const tenantClaim = payload.tenant_id;
  const tenantId = Array.isArray(tenantClaim) ? tenantClaim[0] : tenantClaim;

  if (!tenantId) {
    throw new Error("MISSING_TENANT");
  }

  return {
    sub: payload.sub,
    email: payload.email,
    tenantId,
    roles
  };
}

export function requireRole(user: AuthUser, allowedRoles: string[]) {
  const allowed = allowedRoles.some((role) => user.roles.includes(role));

  if (!allowed) {
    throw new Error("FORBIDDEN");
  }
}