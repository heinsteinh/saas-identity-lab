import { useEffect, useState } from "react";
import { keycloak } from "./keycloak";

const BFF_URL = "http://localhost:3000";

type UserProfile = {
  sub: string;
  email?: string;
  tenantId: string;
  roles: string[];
};

type WeatherInfo = {
  city: string;
  temperatureCelsius: number;
  condition: string;
  tenantId: string;
};

async function authedFetch<T>(path: string): Promise<T> {
  await keycloak.updateToken(30);

  const res = await fetch(`${BFF_URL}${path}`, {
    headers: {
      Authorization: `Bearer ${keycloak.token}`,
    },
    credentials: "include",
  });

  const body = await res.json().catch(() => ({}));

  if (!res.ok) {
    throw new Error(body.error ?? `Request failed (${res.status})`);
  }

  return body as T;
}

export function App({ authenticated }: { authenticated: boolean }) {
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [weather, setWeather] = useState<WeatherInfo | null>(null);
  const [loading, setLoading] = useState<"profile" | "weather" | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!authenticated) {
      return;
    }

    setLoading("profile");
    setError(null);

    authedFetch<{ user: UserProfile }>("/api/me")
      .then((data) => setProfile(data.user))
      .catch((e) =>
        setError(e instanceof Error ? e.message : "Failed to load profile")
      )
      .finally(() => setLoading(null));
  }, [authenticated]);

  async function fetchWeather() {
    setLoading("weather");
    setError(null);

    try {
      const data = await authedFetch<{ weather: WeatherInfo }>("/api/weather");
      setWeather(data.weather);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load weather");
    } finally {
      setLoading(null);
    }
  }

  if (!authenticated) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-slate-950 text-slate-100">
        <div className="w-full max-w-md rounded-2xl bg-slate-900 p-8 shadow-xl">
          <h1 className="text-3xl font-bold">SaaS Identity Lab</h1>
          <p className="mt-3 text-slate-400">
            React → Keycloak OIDC → Fastify BFF → gRPC API
          </p>
          <button
            type="button"
            onClick={() => keycloak.login()}
            className="mt-8 w-full rounded-xl bg-blue-600 px-5 py-3 font-semibold text-white hover:bg-blue-500"
          >
            Login with Keycloak
          </button>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100">
      <div className="mx-auto max-w-3xl px-6 py-10 space-y-6">
        <header className="flex items-center justify-between">
          <h1 className="text-2xl font-bold">SaaS Identity Lab</h1>
          <button
            type="button"
            onClick={() => keycloak.logout()}
            className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold hover:bg-red-500"
          >
            Logout
          </button>
        </header>

        <section className="rounded-2xl bg-slate-900 p-6 shadow-xl">
          <h2 className="text-lg font-semibold text-slate-200">Profile</h2>

          {loading === "profile" && (
            <p className="mt-3 text-slate-400">Loading profile…</p>
          )}

          {profile && (
            <dl className="mt-4 grid grid-cols-[max-content_1fr] gap-x-6 gap-y-2 text-sm">
              <dt className="text-slate-400">Email</dt>
              <dd className="text-slate-100">{profile.email ?? "—"}</dd>

              <dt className="text-slate-400">Subject</dt>
              <dd className="font-mono text-xs text-slate-300 break-all">
                {profile.sub}
              </dd>

              <dt className="text-slate-400">Tenant</dt>
              <dd className="text-slate-100">{profile.tenantId}</dd>

              <dt className="text-slate-400">Roles</dt>
              <dd className="flex flex-wrap gap-2">
                {profile.roles.length === 0 && (
                  <span className="text-slate-500">none</span>
                )}
                {profile.roles.map((role) => (
                  <span
                    key={role}
                    className="rounded-full border border-blue-700/40 bg-blue-600/20 px-3 py-0.5 text-xs font-medium text-blue-300"
                  >
                    {role}
                  </span>
                ))}
              </dd>
            </dl>
          )}
        </section>

        <section className="rounded-2xl bg-slate-900 p-6 shadow-xl">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold text-slate-200">
              Weather (via gRPC)
            </h2>
            <button
              type="button"
              onClick={fetchWeather}
              disabled={loading === "weather"}
              className="rounded-lg bg-green-600 px-4 py-2 text-sm font-semibold text-white hover:bg-green-500 disabled:opacity-60"
            >
              {loading === "weather"
                ? "Loading…"
                : weather
                  ? "Refresh"
                  : "Get current weather"}
            </button>
          </div>

          {weather && (
            <dl className="mt-4 grid grid-cols-[max-content_1fr] gap-x-6 gap-y-2 text-sm">
              <dt className="text-slate-400">City</dt>
              <dd className="text-slate-100">{weather.city}</dd>

              <dt className="text-slate-400">Temperature</dt>
              <dd className="text-slate-100">
                {weather.temperatureCelsius} °C
              </dd>

              <dt className="text-slate-400">Condition</dt>
              <dd className="text-slate-100">{weather.condition}</dd>

              <dt className="text-slate-400">Tenant</dt>
              <dd className="text-slate-100">{weather.tenantId}</dd>
            </dl>
          )}
        </section>

        {error && (
          <div className="rounded-2xl border border-red-800/50 bg-red-900/40 p-4 text-red-200">
            {error}
          </div>
        )}
      </div>
    </main>
  );
}
