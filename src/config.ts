export interface AppConfig {
  airtable: { pat: string; baseId: string; table: string };
  notion: { token: string; databaseId: string };
  webhookMacSecret: string;
  pageSize: number;
  titleField: string;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const required = (name: string): string => {
    const value = env[name];
    if (!value) throw new Error(`Missing required env var: ${name}`);
    return value;
  };
  return {
    airtable: {
      pat: required("AIRTABLE_PAT"),
      baseId: required("AIRTABLE_BASE_ID"),
      table: required("AIRTABLE_TABLE"),
    },
    notion: {
      token: required("NOTION_TOKEN"),
      databaseId: required("NOTION_DATABASE_ID"),
    },
    webhookMacSecret: env.AIRTABLE_WEBHOOK_MAC_SECRET ?? "",
    pageSize: Number(env.SYNC_PAGE_SIZE ?? "100"),
    titleField: env.TITLE_FIELD ?? "Name",
  };
}
