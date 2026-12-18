import path from "node:path";
import dotenv from "dotenv";
import { createApp } from "./app";

// Load environment variables from backend/.env or the root .env if they exist
dotenv.config({ path: path.resolve(__dirname, "../../.env") });
dotenv.config({ path: path.resolve(__dirname, "../../../.env") });

const port = Number(process.env.PORT) || 4000;
const webhookSecret =
  process.env.WEBHOOK_SECRET ?? "whsec_dev_local_secret_change_me";

const app = createApp({ webhookSecret });

app.listen(port, () => {
  console.log(`Fintech Payment API listening on http://localhost:${port}`);
});
