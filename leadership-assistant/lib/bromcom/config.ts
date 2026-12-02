/**
 * Bromcom API configuration, read only from env variables.
 * Switching sandbox (20001) -> BGA (17579) is a change of env values only.
 */
export interface BromcomConfig {
  baseUrl: string;
  apiPath: string;
  appIdHeader: string;
  appSecretHeader: string;
  appId: string;
  appSecret: string;
  schoolId: string;
  schoolIdParam: string;
  pageSize: number;
}

export class BromcomConfigError extends Error {}

const REQUIRED = [
  ["BROMCOM_API_PATH", "v2 path from the Partner Portal API Documentation page"],
  ["BROMCOM_APP_ID_HEADER", "header name for the Application ID (API Documentation page)"],
  ["BROMCOM_APP_SECRET_HEADER", "header name for the Application Secret (API Documentation page)"],
  ["BROMCOM_APP_ID", "Application ID"],
  ["BROMCOM_APP_SECRET", "Application Secret"],
  ["BROMCOM_SCHOOL_ID", "school ID (20001 sandbox, 17579 BGA)"],
] as const;

export function loadBromcomConfig(env: Record<string, string | undefined> = process.env): BromcomConfig {
  const missing = REQUIRED.filter(([k]) => !env[k]?.trim()).map(([k, why]) => `${k} (${why})`);
  if (missing.length) {
    throw new BromcomConfigError(`Bromcom client is not configured. Missing env: ${missing.join("; ")}`);
  }
  const pageSize = Number(env.BROMCOM_PAGE_SIZE ?? 100000);
  if (!Number.isInteger(pageSize) || pageSize <= 0) {
    throw new BromcomConfigError("BROMCOM_PAGE_SIZE must be a positive integer");
  }
  return {
    baseUrl: env.BROMCOM_BASE_URL?.trim() || "https://api.bromcomcloud.com/",
    apiPath: env.BROMCOM_API_PATH!.trim(),
    appIdHeader: env.BROMCOM_APP_ID_HEADER!.trim(),
    appSecretHeader: env.BROMCOM_APP_SECRET_HEADER!.trim(),
    appId: env.BROMCOM_APP_ID!.trim(),
    appSecret: env.BROMCOM_APP_SECRET!.trim(),
    schoolId: env.BROMCOM_SCHOOL_ID!.trim(),
    schoolIdParam: env.BROMCOM_SCHOOL_ID_PARAM?.trim() || "schoolId",
    pageSize,
  };
}
