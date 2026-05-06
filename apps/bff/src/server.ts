import Fastify from "fastify";
import cors from "@fastify/cors";
import cookie from "@fastify/cookie";
import session from "@fastify/session";
import Redis from "ioredis";
import { verifyAccessToken, requireRole } from "./auth.js";
import { getCurrentWeather } from "./grpc-client.js";

const app = Fastify({
  logger: true
});

const redis = new Redis("redis://localhost:6379");

await app.register(cors, {
  origin: "http://localhost:5173",
  credentials: true
});

await app.register(cookie);

await app.register(session, {
  secret: "replace-this-with-32-plus-random-characters-in-prod",
  cookieName: "sid",
  cookie: {
    secure: false,
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60
  },
  saveUninitialized: false
});

app.get("/health", async () => ({
  status: "ok"
}));

app.get("/api/me", async (request, reply) => {
  const header = request.headers.authorization;

  if (!header?.startsWith("Bearer ")) {
    return reply.code(401).send({ error: "Missing bearer token" });
  }

  const token = header.slice("Bearer ".length);
  const user = await verifyAccessToken(token);

  request.session.set("user", user);

  return {
    user
  };
});

app.get("/api/weather", async (request, reply) => {
  const header = request.headers.authorization;

  if (!header?.startsWith("Bearer ")) {
    return reply.code(401).send({ error: "Missing bearer token" });
  }

  const token = header.slice("Bearer ".length);
  const user = await verifyAccessToken(token);

  try {
    requireRole(user, ["tenant_admin", "tenant_viewer"]);

    const weather = await getCurrentWeather(token, user.tenantId);

    return {
      user,
      weather
    };
  } catch (error: any) {
    if (error.message === "FORBIDDEN") {
      return reply.code(403).send({
        error: "Insufficient permissions"
      });
    }

    request.log.error(error);

    return reply.code(500).send({
      error: "Internal server error"
    });
  }
});

await app.listen({
  port: 3000,
  host: "0.0.0.0"
});