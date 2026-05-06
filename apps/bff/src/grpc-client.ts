import grpc from "@grpc/grpc-js";
import protoLoader from "@grpc/proto-loader";
import path from "node:path";

const protoPath = path.resolve(process.cwd(), "../grpc-api/proto/weather.proto");

const packageDefinition = protoLoader.loadSync(protoPath, {
  keepCase: true,
  longs: String,
  enums: String,
  defaults: true,
  oneofs: true
});

const proto = grpc.loadPackageDefinition(packageDefinition) as any;

const grpcTarget = process.env.GRPC_TARGET ?? `localhost:${process.env.GRPC_PORT ?? "50051"}`;

const client = new proto.weather.WeatherService(
  grpcTarget,
  grpc.credentials.createInsecure()
);

export function getCurrentWeather(accessToken: string, tenantId: string) {
  return new Promise((resolve, reject) => {
    const metadata = new grpc.Metadata();

    metadata.add("authorization", `Bearer ${accessToken}`);
    metadata.add("x-tenant-id", tenantId);

    client.GetCurrentWeather(
      {
        city: "Bergisch Gladbach"
      },
      metadata,
      (err: grpc.ServiceError | null, response: unknown) => {
        if (err) {
          reject(err);
          return;
        }

        resolve(response);
      }
    );
  });
}