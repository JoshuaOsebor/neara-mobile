const streamifier = require("streamifier");
const cloudinary = require("../config/cloudinary");

function uploadToCloudinary(fileBuffer, options = {}) {
  return new Promise((resolve, reject) => {
    if (!fileBuffer || !Buffer.isBuffer(fileBuffer)) {
      reject(new Error("A valid image buffer is required for upload."));
      return;
    }

    const uploadStream = cloudinary.uploader.upload_stream(
      {
        folder: options.folder || "neara/uploads",
        resource_type: "image",
      },
      (error, result) => {
        if (error) {
          reject(error);
          return;
        }

        resolve({
          public_id: result.public_id,
          secure_url: result.secure_url,
        });
      },
    );

    streamifier.createReadStream(fileBuffer).pipe(uploadStream);
  });
}

module.exports = uploadToCloudinary;
