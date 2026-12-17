import { ConsentScreen } from "@tallyhand/web-ui";

type Query = Record<string, string | string[] | undefined>;

/** OAuth consent. The query string comes from the host request. */
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Query>;
}) {
  const query = await searchParams;
  return (
    <ConsentScreen
      clientId={first(query.client_id)}
      redirectUri={first(query.redirect_uri)}
      scope={first(query.scope)}
      oauthQuery={queryString(query)}
    />
  );
}

function first(value: string | string[] | undefined): string {
  if (Array.isArray(value)) {
    return value[0] ?? "";
  }
  return value ?? "";
}

function queryString(query: Query): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (Array.isArray(value)) {
      for (const item of value) {
        params.append(key, item);
      }
    } else if (value !== undefined) {
      params.append(key, value);
    }
  }
  return params.toString();
}
