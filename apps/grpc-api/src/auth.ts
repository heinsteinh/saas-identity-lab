import { createRemoteJWKSet, jwtVerify } from "jose";

const issuer = "http://localhost:8080/realms/saas-platform";

const jwks = createRemoteJWKSet(
  new URL(`${issuer}/protocol/openid-connect/certs`)
);

export type GrpcUser = {
  sub: string;
  tenantId: string;
  roles: string[];
};

export async function verifyGrpcToken(token: string): Promise<GrpcUser> {
  const result = await jwtVerify(token, jwks, {
    issuer,
    audience: "saas-grpc-api"
  });

  const payload = result.payload as any;

  const tenantClaim = payload.tenant_id;
  const tenantId = Array.isArray(tenantClaim) ? tenantClaim[0] : tenantClaim;

  if (!tenantId) {
    throw new Error("MISSING_TENANT");
  }

  return {
    sub: payload.sub,
    tenantId,
    roles: payload.realm_access?.roles ?? []
  };
}

export function assertTenantAccess(user: GrpcUser, requestedTenantId: string) {
  if (user.tenantId !== requestedTenantId) {
    throw new Error("TENANT_MISMATCH");
  }
}

export function assertAnyRole(user: GrpcUser, roles: string[]) {
  const ok = roles.some((role) => user.roles.includes(role));

  if (!ok) {
    throw new Error("FORBIDDEN");
  }
}