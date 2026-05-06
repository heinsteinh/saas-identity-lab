import grpc from "@grpc/grpc-js";
import protoLoader from "@grpc/proto-loader";
import path from "node:path";
import {
  verifyGrpcToken,
  assertAnyRole,
  assertTenantAccess
} from "./auth.js";

const protoPath = path.resolve(process.cwd(), "proto/weather.proto");

const packageDefinition = protoLoader.loadSync(protoPath, {
  keepCase: true,
  longs: String,
  enums: String,
  defaults: true,
  oneofs: true
});

const proto = grpc.loadPackageDefinition(packageDefinition) as any;

async function getCurrentWeather(call: any, callback: any) {
  try {
    const authHeader = call.metadata.get("authorization")[0] as string | undefined;
    const tenantId = call.metadata.get("x-tenant-id")[0] as string | undefined;

    if (!authHeader?.startsWith("Bearer ")) {
      callback({
        code: grpc.status.UNAUTHENTICATED,
        message: "Missing bearer token"
      });
      return;
    }

    if (!tenantId) {
      callback({
        code: grpc.status.INVALID_ARGUMENT,
        message: "Missing tenant id"
      });
      return;
    }

    const token = authHeader.slice("Bearer ".length);
    const user = await verifyGrpcToken(token);

    assertTenantAccess(user, tenantId);
    assertAnyRole(user, ["tenant_admin", "tenant_viewer"]);

    callback(null, {
      city: call.request.city,
      temperatureCelsius: 18.5,
      condition: "Cloudy",
      tenantId
    });
  } catch (error: any) {
    if (error.message === "TENANT_MISMATCH") {
      callback({
        code: grpc.status.PERMISSION_DENIED,
        message: "Tenant mismatch"
      });
      return;
    }

    if (error.message === "FORBIDDEN") {
      callback({
        code: grpc.status.PERMISSION_DENIED,
        message: "Forbidden"
      });
      return;
    }

    callback({
      code: grpc.status.UNAUTHENTICATED,
      message: "Invalid token"
    });
  }
}

const server = new grpc.Server();

server.addService(proto.weather.WeatherService.service, {
  GetCurrentWeather: getCurrentWeather
});

const grpcPort = process.env.GRPC_PORT ?? "50051";

server.bindAsync(
  `0.0.0.0:${grpcPort}`,
  grpc.ServerCredentials.createInsecure(),
  (error, port) => {
    if (error) {
      console.error(error);
      process.exit(1);
    }

    console.log(`gRPC server listening on ${port}`);
    server.start();
  }
);