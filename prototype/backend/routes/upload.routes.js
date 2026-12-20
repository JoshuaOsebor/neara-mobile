const express = require("express");
const multer = require("multer");
const rateLimit = require("express-rate-limit");
const authMiddleware = require("../middleware/authMiddleware");
const { uploadSingleImage } = require("../middleware/upload");
const uploadToCloudinary = require("../utils/uploadToCloudinary");

const router = express.Router();

// Only signed-in users may upload, and only at a sane pace (store and product
// photos). Previously this endpoint accepted anonymous uploads.
const uploadLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => `user:${req.user?.id ?? "anonymous"}`,
  message: { message: "Too many uploads. Please wait a moment and try again." },
});

router.post("/test", authMiddleware, uploadLimiter, (req, res) => {
  uploadSingleImage(req, res, async (uploadError) => {
    if (uploadError instanceof multer.MulterError) {
      if (uploadError.code === "LIMIT_FILE_SIZE") {
        return res.status(413).json({
          message: "Image size exceeds 5MB limit.",
        });
      }

      return res.status(400).json({
        message: uploadError.message || "Invalid upload request.",
      });
    }

    if (uploadError) {
      return res.status(400).json({
        message: uploadError.message || "Invalid image upload.",
      });
    }

    if (!req.file || !req.file.buffer) {
      return res.status(400).json({
        message: 'Image file is required in field "image".',
      });
    }

    try {
      const uploadResult = await uploadToCloudinary(req.file.buffer, {
        folder: `neara/users/${Number(req.user.id)}`,
      });

      console.info("[upload][test] Cloudinary upload succeeded", {
        public_id: uploadResult.public_id,
      });

      return res.status(200).json({
        message: "Image uploaded successfully.",
        public_id: uploadResult.public_id,
        secure_url: uploadResult.secure_url,
      });
    } catch (error) {
      const isDev = process.env.NODE_ENV !== "production";
      console.error("[upload][test] Cloudinary upload failed", {
        error: error?.message || String(error),
      });

      return res.status(500).json({
        message: isDev
          ? `Failed to upload image: ${error?.message || String(error)}`
          : "Failed to upload image.",
      });
    }
  });
});

module.exports = router;
