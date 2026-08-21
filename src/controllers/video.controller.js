import mongoose, { isValidObjectId } from "mongoose";
import { Video } from "../models/video.model.js";
import { User } from "../models/user.model.js";
import { Like } from "../models/like.model.js";
import { apiRes } from "../utils/apiRes.js";
import { apiError } from "../utils/apiError.js";
import { asynchandler } from "../utils/asynchandler.js";
import { uploadOnCloud, deleteFromCloudinary } from "../utils/file.js";

const getAllVideos = asynchandler(async (req, res) => {
  let {
    page = 1,
    limit,
    query,
    sortBy = "createdAt",
    sortType = "desc",
    userId,
  } = req.query;

  const filter = {};

  if (userId) {
    filter.owner = userId;
    // If requester is not the channel owner, only return public videos
    if (!req.user || req.user._id.toString() !== userId.toString()) {
      filter.isPublic = { $ne: false };
    }
  } else {
    // General video feed / search — only show public videos
    filter.isPublic = { $ne: false };
  }

  if (query) {
    filter.title = {
      $regex: query,
      $options: "i",
    };
  }

  let videoQuery = Video.find(filter)
    .populate("owner", "userName fullName avatar email")
    .sort({
      [sortBy]: sortType === "asc" ? 1 : -1,
    });

  if (limit) {
    const pages = parseInt(page || 1, 10);
    const limits = parseInt(limit, 10);
    videoQuery = videoQuery.skip((pages - 1) * limits).limit(limits);
  }

  const videos = await videoQuery;

  return res
    .status(200)
    .json(new apiRes(200, videos, "videos fetched successfully"));
});

const publishAVideo = asynchandler(async (req, res) => {
  const { title, description } = req.body;

  if (!req.files) {
    throw new apiError(400, "video file missing");
  }

  if (!req.files?.thumbnail?.length) {
    throw new apiError(400, "thumbnail file missing");
  }

  const videoLocalPath = req.files.video?.[0].path;
  const thumbnailLocalPath = req.files.thumbnail?.[0].path;

  if (!(videoLocalPath || thumbnailLocalPath)) {
    throw new apiError(400, "files are missing");
  }

  const video = await uploadOnCloud(videoLocalPath);
  const thumbnail = await uploadOnCloud(thumbnailLocalPath);
  if (!(video || thumbnail)) {
    throw new apiError(400, "files are required");
  }

  const videoFileUrl = (video?.secure_url || video?.url || "").replace(/^http:\/\//, "https://");
  const thumbnailUrl = (thumbnail?.secure_url || thumbnail?.url || "").replace(/^http:\/\//, "https://");

  const upVideo = await Video.create({
    videoFile: videoFileUrl,
    thumbnail: thumbnailUrl,
    title,
    description,
    durtion: video?.duration,
    owner: req.user?._id,
    isPublic: true,
  });

  return res
    .status(200)
    .json(
      new apiRes(
        200,
        upVideo,
        "video and thumbnail uploaded successfully",
      ),
    );
});

const getVideoById = asynchandler(async (req, res) => {
  const { videoId } = req.params;
  if (!videoId || !isValidObjectId(videoId)) {
    throw new apiError(400, "Invalid video ID");
  }

  const video = await Video.findById(videoId);
  if (!video) {
    throw new apiError(404, "video not existing");
  }

  // Privacy check: if video is private, only owner can access
  if (video.isPublic === false) {
    const isOwner = req.user && req.user._id.toString() === video.owner.toString();
    if (!isOwner) {
      throw new apiError(403, "This video is private");
    }
  }

  if (req.user?._id) {
    const alreadyViewed = video.viewedBy?.some(
      (id) => id.toString() === req.user._id.toString(),
    );
    if (!alreadyViewed) {
      video.views += 1;
      video.viewedBy.push(req.user._id);
      await video.save();
    }

    await User.findByIdAndUpdate(req.user._id, {
      $pull: { watchHistory: videoId },
    });
    await User.findByIdAndUpdate(req.user._id, {
      $push: { watchHistory: { $each: [videoId], $position: 0 } },
    });
  } else {
    video.views += 1;
    await video.save();
  }

  const videoById = await Video.findById(videoId).populate(
    "owner",
    "userName fullName avatar email",
  );

  const videoObjId = isValidObjectId(videoId)
    ? new mongoose.Types.ObjectId(videoId)
    : videoId;

  const videoObj = videoById.toObject();

  const likesCount = await Like.countDocuments({
    $or: [{ video: videoId }, { video: videoObjId }],
  });
  videoObj.likesCount = likesCount;

  if (req.user?._id) {
    const userId = req.user._id;
    const userLike = await Like.findOne({
      $and: [
        { $or: [{ video: videoId }, { video: videoObjId }] },
        { $or: [{ likedBy: userId }, { likedBy: userId.toString() }] },
      ],
    });
    videoObj.isLiked = !!userLike;
  } else {
    videoObj.isLiked = false;
  }

  return res
    .status(200)
    .json(new apiRes(200, videoObj, "video successfully fetched by id"));
});

const updateVideo = asynchandler(async (req, res) => {
  const { videoId } = req.params;

  const videoById = await Video.findById(videoId);

  if (!videoById) {
    throw new apiError(404, "video not existing");
  }

  // Check ownership
  if (videoById.owner.toString() !== req.user._id.toString()) {
    throw new apiError(403, "Unauthorized to edit this video");
  }

  const { title, description } = req.body;
  let newtitle;
  if (title && title.length > 0) {
    newtitle = title;
  }

  let newdesc;
  if (description && description.length > 0) {
    newdesc = description;
  }

  let newthu;
  if (req.files?.thumbnail?.length > 0) {
    const thumbnailLocalPath = req.files.thumbnail?.[0].path;
    const thumbnail = await uploadOnCloud(thumbnailLocalPath);

    if (!thumbnail) {
      throw new apiError(400, "thumbnail are required");
    }
    newthu = thumbnail.secure_url;
  }

  const upVideo = await Video.findByIdAndUpdate(
    videoId,
    {
      thumbnail: newthu || videoById.thumbnail,
      title: newtitle || videoById.title,
      description: newdesc || videoById.description,
    },
    { new: true },
  );

  return res
    .status(200)
    .json(new apiRes(200, upVideo, "video details updated successfully"));
});

const deleteVideo = asynchandler(async (req, res) => {
  const { videoId } = req.params;

  const video = await Video.findById(videoId);
  if (!video) {
    throw new apiError(404, "Video not found");
  }

  if (video.owner.toString() !== req.user._id.toString()) {
    throw new apiError(403, "Unauthorized to delete this video");
  }

  await Video.findByIdAndDelete(videoId);

  if (video.videoFile) {
    await deleteFromCloudinary(video.videoFile);
  }

  if (video.thumbnail) {
    await deleteFromCloudinary(video.thumbnail);
  }
  return res
    .status(200)
    .json(new apiRes(200, video, "video deleted successfully"));
});

const togglePublishStatus = asynchandler(async (req, res) => {
  const { videoId } = req.params;
  if (!videoId || !isValidObjectId(videoId)) {
    throw new apiError(400, "Invalid video ID");
  }
  const video = await Video.findById(videoId);
  if (!video) {
    throw new apiError(404, "Video not found");
  }

  if (video.owner.toString() !== req.user._id.toString()) {
    throw new apiError(403, "Unauthorized to toggle publish status");
  }

  video.isPublic = !video.isPublic;
  await video.save();

  return res
    .status(200)
    .json(
      new apiRes(200, video, "video publish status toggled successfully"),
    );
});

export {
  getAllVideos,
  publishAVideo,
  getVideoById,
  updateVideo,
  deleteVideo,
  togglePublishStatus,
};
