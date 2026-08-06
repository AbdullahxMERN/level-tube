import mongoose from "mongoose";
import { Comment } from "../models/comment.model.js";
import { Like } from "../models/like.model.js";
import { apiError } from "../utils/apiError.js";
import { apiRes } from "../utils/apiRes.js";
import { asynchandler } from "../utils/asynchandler.js";

// Fetch root comments for a video with likesCount, isLiked, replyCount from DB
const getVideoComments = asynchandler(async (req, res) => {
  const { videoId } = req.params;
  const userIdStr = req.user?._id ? req.user._id.toString() : null;

  if (!videoId || !mongoose.isValidObjectId(videoId)) {
    return res.status(200).json(new apiRes(200, [], "all comments on video"));
  }

  const videoObjId = new mongoose.Types.ObjectId(videoId);

  const pipeline = [
    // Only root comments for this video (parentComment is null or missing)
    {
      $match: {
        $and: [
          {
            $or: [
              { video: videoId },
              { video: videoObjId },
            ],
          },
          {
            $or: [
              { parentComment: null },
              { parentComment: { $exists: false } },
            ],
          },
        ],
      },
    },
    // Sort newest first
    { $sort: { createdAt: -1 } },
    // Lookup owner details safely (matching ObjectId or String)
    {
      $lookup: {
        from: "users",
        let: { ownerId: "$owner" },
        pipeline: [
          {
            $match: {
              $expr: {
                $or: [
                  { $eq: ["$_id", "$$ownerId"] },
                  {
                    $eq: [
                      { $convert: { input: "$_id", to: "string", onError: "", onNull: "" } },
                      { $convert: { input: "$$ownerId", to: "string", onError: "", onNull: "" } },
                    ],
                  },
                ],
              },
            },
          },
          { $project: { userName: 1, fullName: 1, avatar: 1 } },
        ],
        as: "owner",
      },
    },
    {
      $unwind: {
        path: "$owner",
        preserveNullAndEmptyArrays: true,
      },
    },
    // Count likes for each comment safely
    {
      $lookup: {
        from: "likes",
        let: { commentId: "$_id" },
        pipeline: [
          {
            $match: {
              $expr: {
                $and: [
                  { $ne: ["$comment", null] },
                  {
                    $or: [
                      { $eq: ["$comment", "$$commentId"] },
                      {
                        $eq: [
                          { $convert: { input: "$comment", to: "string", onError: "", onNull: "" } },
                          { $convert: { input: "$$commentId", to: "string", onError: "", onNull: "" } },
                        ],
                      },
                    ],
                  },
                ],
              },
            },
          },
        ],
        as: "likes",
      },
    },
    // Count replies for each comment safely
    {
      $lookup: {
        from: "comments",
        let: { rootId: "$_id" },
        pipeline: [
          {
            $match: {
              $expr: {
                $and: [
                  { $ne: ["$parentComment", null] },
                  {
                    $or: [
                      { $eq: ["$parentComment", "$$rootId"] },
                      {
                        $eq: [
                          { $convert: { input: "$parentComment", to: "string", onError: "", onNull: "" } },
                          { $convert: { input: "$$rootId", to: "string", onError: "", onNull: "" } },
                        ],
                      },
                    ],
                  },
                ],
              },
            },
          },
        ],
        as: "replies",
      },
    },
    // Project final shape
    {
      $addFields: {
        likesCount: { $size: "$likes" },
        replyCount: { $size: "$replies" },
        isLiked: userIdStr
          ? {
              $gt: [
                {
                  $size: {
                    $filter: {
                      input: "$likes",
                      as: "like",
                      cond: {
                        $and: [
                          { $ne: ["$$like.likedBy", null] },
                          {
                            $eq: [
                              { $convert: { input: "$$like.likedBy", to: "string", onError: "", onNull: "" } },
                              userIdStr,
                            ],
                          },
                        ],
                      },
                    },
                  },
                },
                0,
              ],
            }
          : false,
      },
    },
    {
      $project: {
        content: 1,
        video: 1,
        owner: 1,
        parentComment: 1,
        createdAt: 1,
        updatedAt: 1,
        likesCount: 1,
        replyCount: 1,
        isLiked: 1,
      },
    },
  ];

  const allComments = await Comment.aggregate(pipeline);

  return res
    .status(200)
    .json(new apiRes(200, allComments, "all comments on video"));
});

// Add a root-level comment on a video
const addComment = asynchandler(async (req, res) => {
  const { videoId } = req.params;
  const { content } = req?.body;

  if (!content?.trim()) {
    throw new apiError(400, "Comment content is required");
  }

  const comment = await Comment.create({
    video: videoId,
    content: content.trim(),
    owner: req.user._id,
    parentComment: null,
  });

  const populatedComment = await comment.populate(
    "owner",
    "userName fullName avatar",
  );

  const result = populatedComment.toObject();
  result.likesCount = 0;
  result.replyCount = 0;
  result.isLiked = false;

  return res
    .status(200)
    .json(new apiRes(200, result, "comment added to a video"));
});

// Add a reply to an existing comment
const addReply = asynchandler(async (req, res) => {
  const { commentId } = req.params;
  const { content } = req?.body;

  if (!content?.trim()) {
    throw new apiError(400, "Reply content is required");
  }

  const parentComment = await Comment.findById(commentId);
  if (!parentComment) {
    throw new apiError(404, "Parent comment not found");
  }

  const reply = await Comment.create({
    video: parentComment.video,
    content: content.trim(),
    owner: req.user._id,
    parentComment: commentId,
  });

  const populatedReply = await reply.populate(
    "owner",
    "userName fullName avatar",
  );

  const result = populatedReply.toObject();
  result.likesCount = 0;
  result.isLiked = false;

  return res
    .status(200)
    .json(new apiRes(200, result, "reply added to comment"));
});

// Get all replies for a comment, with likes data
const getReplies = asynchandler(async (req, res) => {
  const { commentId } = req.params;
  const userIdStr = req.user?._id ? req.user._id.toString() : null;

  if (!commentId || !mongoose.isValidObjectId(commentId)) {
    return res.status(200).json(new apiRes(200, [], "replies fetched"));
  }

  const commentObjId = new mongoose.Types.ObjectId(commentId);

  const pipeline = [
    {
      $match: {
        $or: [
          { parentComment: commentId },
          { parentComment: commentObjId },
        ],
      },
    },
    // Sort oldest first (chronological)
    { $sort: { createdAt: 1 } },
    // Lookup owner details safely
    {
      $lookup: {
        from: "users",
        let: { ownerId: "$owner" },
        pipeline: [
          {
            $match: {
              $expr: {
                $or: [
                  { $eq: ["$_id", "$$ownerId"] },
                  {
                    $eq: [
                      { $convert: { input: "$_id", to: "string", onError: "", onNull: "" } },
                      { $convert: { input: "$$ownerId", to: "string", onError: "", onNull: "" } },
                    ],
                  },
                ],
              },
            },
          },
          { $project: { userName: 1, fullName: 1, avatar: 1 } },
        ],
        as: "owner",
      },
    },
    {
      $unwind: {
        path: "$owner",
        preserveNullAndEmptyArrays: true,
      },
    },
    // Count likes safely
    {
      $lookup: {
        from: "likes",
        let: { replyId: "$_id" },
        pipeline: [
          {
            $match: {
              $expr: {
                $and: [
                  { $ne: ["$comment", null] },
                  {
                    $or: [
                      { $eq: ["$comment", "$$replyId"] },
                      {
                        $eq: [
                          { $convert: { input: "$comment", to: "string", onError: "", onNull: "" } },
                          { $convert: { input: "$$replyId", to: "string", onError: "", onNull: "" } },
                        ],
                      },
                    ],
                  },
                ],
              },
            },
          },
        ],
        as: "likes",
      },
    },
    {
      $addFields: {
        likesCount: { $size: "$likes" },
        isLiked: userIdStr
          ? {
              $gt: [
                {
                  $size: {
                    $filter: {
                      input: "$likes",
                      as: "like",
                      cond: {
                        $and: [
                          { $ne: ["$$like.likedBy", null] },
                          {
                            $eq: [
                              { $convert: { input: "$$like.likedBy", to: "string", onError: "", onNull: "" } },
                              userIdStr,
                            ],
                          },
                        ],
                      },
                    },
                  },
                },
                0,
              ],
            }
          : false,
      },
    },
    {
      $project: {
        content: 1,
        video: 1,
        owner: 1,
        parentComment: 1,
        createdAt: 1,
        updatedAt: 1,
        likesCount: 1,
        isLiked: 1,
      },
    },
  ];

  const replies = await Comment.aggregate(pipeline);

  return res
    .status(200)
    .json(new apiRes(200, replies, "replies fetched"));
});

const updateComment = asynchandler(async (req, res) => {
  const { commentId } = req.params;
  const { content } = req?.body;
  const upComment = await Comment.findByIdAndUpdate(
    commentId,
    { content: content },
    { new: true },
  ).populate("owner", "userName fullName avatar");

  if (!upComment) {
    throw new apiError(404, "Comment not found");
  }

  return res.status(200).json(new apiRes(200, upComment, "comment is updated"));
});

const deleteComment = asynchandler(async (req, res) => {
  const { commentId } = req.params;

  const comment = await Comment.findById(commentId);
  if (!comment) {
    throw new apiError(404, "Comment not found");
  }

  // If it's a root comment, also delete all child replies and their likes
  if (!comment.parentComment) {
    const childReplies = await Comment.find({ parentComment: commentId }).select("_id");
    const childIds = childReplies.map((r) => r._id);

    if (childIds.length > 0) {
      await Like.deleteMany({ comment: { $in: childIds } });
    }

    await Comment.deleteMany({ parentComment: commentId });
  }

  // Delete likes on this comment itself
  await Like.deleteMany({ comment: commentId });

  // Delete the comment
  await Comment.findByIdAndDelete(commentId);

  return res.status(200).json(new apiRes(200, null, "comment is deleted"));
});

export {
  getVideoComments,
  addComment,
  addReply,
  getReplies,
  updateComment,
  deleteComment,
};
