import mongoose, { isValidObjectId } from "mongoose";
import { Like } from "../models/like.model.js";
import { apiError } from "../utils/apiError.js";
import { apiRes } from "../utils/apiRes.js";
import { asynchandler } from "../utils/asynchandler.js";

const toggleVideoLike = asynchandler(async (req, res) => {
  const { videoId } = req.params;
  const userId = req.user._id;

  if (!videoId || !isValidObjectId(videoId)) {
    throw new apiError(400, "Invalid video ID");
  }

  const videoObjId = isValidObjectId(videoId)
    ? new mongoose.Types.ObjectId(videoId)
    : videoId;

  const existingLikes = await Like.find({
    $and: [
      {
        $or: [{ video: videoId }, { video: videoObjId }],
      },
      {
        $or: [{ likedBy: userId }, { likedBy: userId.toString() }],
      },
    ],
  });

  let isLiked = false;

  if (existingLikes.length > 0) {
    const idsToDelete = existingLikes.map((l) => l._id);
    await Like.deleteMany({ _id: { $in: idsToDelete } });
    isLiked = false;
  } else {
    await Like.create({
      video: videoObjId,
      likedBy: userId,
    });
    isLiked = true;
  }

  const likesCount = await Like.countDocuments({
    $or: [{ video: videoId }, { video: videoObjId }],
  });

  return res
    .status(200)
    .json(
      new apiRes(
        200,
        { isLiked, likesCount },
        "like on video is toggled successfully",
      ),
    );
});

const toggleCommentLike = asynchandler(async (req, res) => {
  const { commentId } = req.params;
  const userId = req.user._id;

  if (!commentId) {
    throw new apiError(400, "Comment ID is required");
  }

  const commentObjId = isValidObjectId(commentId)
    ? new mongoose.Types.ObjectId(commentId)
    : commentId;

  // Find any existing like by this user for this comment (supporting ObjectId or String)
  // Use $and to combine both $or conditions — JS objects cannot have duplicate keys
  const existingLikes = await Like.find({
    $and: [
      {
        $or: [
          { comment: commentId },
          { comment: commentObjId },
        ],
      },
      {
        $or: [
          { likedBy: userId },
          { likedBy: userId.toString() },
        ],
      },
    ],
  });

  let isLiked = false;

  if (existingLikes.length > 0) {
    // Delete any existing likes to toggle off and clean duplicates
    const idsToDelete = existingLikes.map((l) => l._id);
    await Like.deleteMany({ _id: { $in: idsToDelete } });
    isLiked = false;
  } else {
    // Create single clean like record using ObjectId
    await Like.create({
      comment: commentObjId,
      likedBy: userId,
    });
    isLiked = true;
  }

  // Get total count of likes for this comment from DB
  const likesCount = await Like.countDocuments({
    $or: [
      { comment: commentId },
      { comment: commentObjId },
    ],
  });

  return res
    .status(200)
    .json(
      new apiRes(
        200,
        { isLiked, likesCount },
        "like on comment is toggled successfully",
      ),
    );
});

const toggleTweetLike = asynchandler(async (req, res) => {
  const { tweetId } = req.params;

  const twe = await Like.findOne({
    tweet: tweetId,
    likedBy: req.user._id,
  });
  if (twe) {
    await Like.findOneAndDelete({
      tweet: tweetId,
      likedBy: req.user._id,
    });
  } else {
    await Like.create({
      tweet: tweetId,
      likedBy: req.user._id,
    });
  }
  return res
    .status(200)
    .json(new apiRes(200, "like on tweet is toggled successfully"));
});

const getLikedVideos = asynchandler(async (req, res) => {
  const user = req.user._id;
  const allLikedVideos = await Like.find({
    likedBy: user,
    video: { $ne: null },
  }).populate({
    path: "video",
    populate: {
      path: "owner",
      select: "userName fullName avatar email",
    },
  });

  const videos = allLikedVideos
    .filter((like) => like.video)
    .map((like) => like.video);

  return res
    .status(200)
    .json(
      new apiRes(
        200,
        videos,
        "all like videos are fetched successfully",
      ),
    );
});

export { toggleCommentLike, toggleTweetLike, toggleVideoLike, getLikedVideos };
