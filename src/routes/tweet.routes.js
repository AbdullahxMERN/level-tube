import { Router } from "express";
import {
  createTweet,
  deleteTweet,
  getAllTweets,
  getUserTweets,
  updateTweet,
} from "../controllers/tweet.controller.js";
import { verifyJwt, verifyJwtOptional } from "../middlewares/auth.middlewares.js";

const router = Router();

// Guests can browse tweets; only mutations require auth
router.route("/").get(verifyJwtOptional, getAllTweets).post(verifyJwt, createTweet);
router.route("/user/:userId").get(verifyJwtOptional, getUserTweets);
router.route("/:tweetId").patch(verifyJwt, updateTweet).delete(verifyJwt, deleteTweet);

export default router;
