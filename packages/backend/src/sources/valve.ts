// Master collection safety valve shared by manual source preview/fetch/icon/extract endpoints
// and scheduled collectors. Reuses existing COLLECT_ENABLED without adding any new env var.
import { Conflict } from "../audit.ts";
import { config } from "../config.ts";

export const COLLECT_DISABLED_MESSAGE =
  "采集安全阀已关闭（COLLECT_ENABLED=false），已拦截外网请求与抓取入队。";

export class CollectDisabledError extends Conflict {
  readonly statusCode = 409;
  constructor(message = COLLECT_DISABLED_MESSAGE) {
    super(message);
    this.name = "CollectDisabledError";
  }
}

export function assertCollectEnabled(): void {
  if (!config.collectEnabled) {
    throw new CollectDisabledError();
  }
}
