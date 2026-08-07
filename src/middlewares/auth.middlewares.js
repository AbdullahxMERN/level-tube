import { User } from "../models/user.model.js";
import { apiError } from "../utils/apiError.js";
import { asynchandler } from "../utils/asynchandler.js";
import jwt from "jsonwebtoken";
import admin from "../config/firebaseAdmin.js";

/**
 * Resolves a User document from either a Custom Backend Access Token
 * OR a Firebase ID Token.
 */
async function resolveUserFromToken(token) {
  if (!token) return null;

  // 1. First attempt verification as a Custom Backend JWT
  try {
    const decoded = jwt.verify(token, process.env.ACCESS_TOKEN_SECRET);
    if (decoded?._id) {
      const user = await User.findById(decoded._id);
      if (user) return user;
    }
  } catch (err) {
    // Not a valid custom JWT or expired custom token, proceed to check Firebase
  }

  // 2. Fallback: attempt verification as a Firebase ID Token (for Google auth)
  try {
    const decoded = await admin.auth().verifyIdToken(token);
    if (decoded && (decoded.email || decoded.uid)) {
      let user = await User.findOne({
        $or: [{ firebaseUid: decoded.uid }, { email: decoded.email }],
      });
      if (user) {
        if (!user.firebaseUid && decoded.uid) {
          user.firebaseUid = decoded.uid;
          await user.save({ validateBeforeSave: false });
        }
        return user;
      }
    }
  } catch (err) {
    // Neither custom JWT nor Firebase token valid
  }

  return null;
}

export const verifyJwt = asynchandler(async (req, res, next) => {
  const token =
    req.cookies?.accessToken ||
    req.header("Authorization")?.replace("Bearer ", "");

  if (!token) {
    throw new apiError(401, "unauthorized request");
  }

  const user = await resolveUserFromToken(token);

  if (!user) {
    throw new apiError(401, "invalid or expired token");
  }

  req.user = user;
  next();
});

export const verifyJwtOptional = asynchandler(async (req, res, next) => {
  const token =
    req.cookies?.accessToken ||
    req.header("Authorization")?.replace("Bearer ", "");

  if (token) {
    const user = await resolveUserFromToken(token);
    if (user) {
      req.user = user;
    }
  }
  next();
});
