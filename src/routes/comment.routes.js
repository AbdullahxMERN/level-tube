import { Router } from "express";
import {
  addComment,
  addReply,
  deleteComment,
  getReplies,
  getVideoComments,
  updateComment,
} from "../controllers/comment.controller.js";
import { verifyJwt, verifyJwtOptional } from "../middlewares/auth.middlewares.js";

const router = Router();

// GET endpoints use verifyJwtOptional so both logged-in and guest users can fetch comments/replies
router.route("/:videoId")
  .get(verifyJwtOptional, getVideoComments)
  .post(verifyJwt, addComment);

router.route("/c/:commentId")
  .delete(verifyJwt, deleteComment)
  .patch(verifyJwt, updateComment);

router.route("/c/:commentId/reply")
  .post(verifyJwt, addReply);

router.route("/c/:commentId/replies")
  .get(verifyJwtOptional, getReplies);

export default router;
