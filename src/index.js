import dotenv from "dotenv";
dotenv.config({
  path: "./.env",
});
import { app } from "./app.js";
import conenctDB from "./db/db.js";

conenctDB()
  .then(() => {
    const server = app.listen(process.env.PORT, () => {
      console.log("app is running", process.env.PORT);
    });
    server.timeout = 10 * 60 * 1000; // 10 minutes for video uploads
    server.keepAliveTimeout = 65000;
  })
  .catch((err) => {
    console.log("error in concection of DB", err);
  });
