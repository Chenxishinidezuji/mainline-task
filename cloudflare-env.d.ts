declare namespace Cloudflare {
  interface Env {
    DB?: D1Database;
    BUCKET?: R2Bucket;
    ARK_API_KEY?: string;
    ARK_MODEL_ID?: string;
  }
}
