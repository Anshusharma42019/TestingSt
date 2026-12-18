import { createApp } from "../src/server/app";

const app = createApp({
  webhookSecret:
    process.env.WEBHOOK_SECRET ?? "whsec_dev_local_secret_change_me",
});

export default app;
