import type { PluginApi } from "vmrm-sdk";

export const runtime: { api: PluginApi | null } = { api: null };

export const errText = (e: unknown) => e instanceof Error ? e.message : String(e);

export const notifyError = (e: unknown) => runtime.api?.notify(errText(e), "error");
