import { Router } from "express";

import { upload } from "../middlewares/multer.middlewares.js";
import {
  getAllVideos,
  publishAVideo,
  getVideoById,
  updateVideo,
  deleteVideo,
  togglePublishStatus,
} from "../controllers/video.controller.js";
import {
  verifyJwt,
  verifyJwtOptional,
} from "../middlewares/auth.middlewares.js";

const router = Router();

router.route("/").get(verifyJwtOptional, getAllVideos);

router.route("/upload").post(
  verifyJwt,
  upload.fields([
    {
      name: "video",
      maxCount: 1,
    },
    {
      name: "thumbnail",
      maxCount: 1,
    },
  ]),
  publishAVideo,
);

router
  .route("/:videoId")
  .get(verifyJwtOptional, getVideoById)
  .delete(verifyJwt, deleteVideo)
  .patch(verifyJwt, upload.single("thumbnail"), updateVideo);

router.route("/toggle/publish/:videoId").patch(verifyJwt, togglePublishStatus);

export default router;
