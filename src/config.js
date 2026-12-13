const mongoose = require("mongoose");

const ROLES = ["admin", "toquan", "topho", "cudan"];

const userSchema = new mongoose.Schema(
  {
    username: { type: String, required: true, unique: true, trim: true, lowercase: true },
    passwordHash: { type: String, required: true, select: false },
    displayName: { type: String, required: true, trim: true },
    role: { type: String, required: true, enum: ROLES },
  },
  { timestamps: true }
);

const residentProfileSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, unique: true },
    name: { type: String, required: true, trim: true },
    apartment: { type: String, required: true, trim: true, uppercase: true },
    dateOfBirth: { type: Date, default: null },
    phone: { type: String, default: "", trim: true },
    email: { type: String, default: "", trim: true, lowercase: true },
    idNumber: { type: String, default: "", trim: true },
  },
  { timestamps: true }
);

const User = mongoose.models.User || mongoose.model("User", userSchema);
const ResidentProfile =
  mongoose.models.ResidentProfile || mongoose.model("ResidentProfile", residentProfileSchema);

async function connectDatabase(uri = process.env.MONGODB_URI) {
  if (!uri) throw new Error("MONGODB_URI chưa được cấu hình");
  await mongoose.connect(uri);
}

module.exports = { ROLES, User, ResidentProfile, connectDatabase };
