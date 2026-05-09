const express = require("express");
const multer = require("multer");
const { uploadSingleImage } = require("../middleware/upload");
const uploadToCloudinary = require("../utils/uploadToCloudinary");

const router = express.Router();

router.post("/test", (req, res) => {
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
      const uploadResult = await uploadToCloudinary(req.file.buffer);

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
