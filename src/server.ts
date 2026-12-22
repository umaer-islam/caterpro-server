import { createApp } from "./app.js";
import { closeDb, connectDb } from "./config/db.js";
import { env } from "./config/env.js";

async function startServer() {
  await connectDb();
  console.log("Connected to MongoDB and verified indexes");

  const app = createApp();
  const server = app.listen(env.PORT, () => {
    console.log(`CaterPro API listening on http://localhost:${env.PORT}`);
  });

  const shutdown = async (signal: string) => {
    console.log(`${signal} received. Closing server gracefully...`);
    server.close(async () => {
      await closeDb();
      process.exit(0);
    });
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

startServer().catch((err) => {
  console.error("Failed to start CaterPro server:", err);
  process.exit(1);
});
