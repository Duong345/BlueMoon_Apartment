require("dotenv").config();

const path = require("path");
const express = require("express");
const session = require("express-session");
const bcrypt = require("bcryptjs");
const { User, ResidentProfile, connectDatabase } = require("./config");

const ROLE_HOME = Object.freeze({
  admin: "/admin/dashboard",
  toquan: "/toquan/dashboard",
  topho: "/topho/dashboard",
  cudan: "/cudan/dashboard",
});

const ROLE_LABEL = Object.freeze({
  admin: "Quản trị viên",
  toquan: "Tổ trưởng",
  topho: "Tổ phó",
  cudan: "Cư dân",
});

function ensureAuthenticated(req, res, next) {
  if (req.session.user) return next();
  return res.redirect("/login");
}

function allowRoles(...roles) {
  return (req, res, next) => {
    if (!req.session.user) return res.redirect("/login");
    if (roles.includes(req.session.user.role)) return next();
    return res.status(403).send("Bạn không có quyền truy cập");
  };
}

function validateProfile(body) {
  const profile = {
    name: String(body.name || "").trim(),
    apartment: String(body.apartment || "").trim().toUpperCase(),
    dateOfBirth: String(body.dateOfBirth || "").trim(),
    phone: String(body.phone || "").trim(),
    email: String(body.email || "").trim().toLowerCase(),
    idNumber: String(body.idNumber || "").trim(),
  };
  const password = String(body.password || "");
  const passwordConfirm = String(body.passwordConfirm || "");
  const errors = [];

  if (profile.name.length < 2 || profile.name.length > 100) errors.push("Họ tên phải có từ 2 đến 100 ký tự");
  if (!/^[A-Z0-9-]{2,20}$/.test(profile.apartment)) errors.push("Mã căn hộ không hợp lệ");
  if (profile.phone && !/^(0|\+84)\d{9}$/.test(profile.phone)) errors.push("Số điện thoại không hợp lệ");
  if (profile.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(profile.email)) errors.push("Email không hợp lệ");
  if (profile.idNumber && !/^\d{9}(\d{3})?$/.test(profile.idNumber)) errors.push("CCCD/CMND phải có 9 hoặc 12 chữ số");
  if (profile.dateOfBirth && Number.isNaN(Date.parse(profile.dateOfBirth))) errors.push("Ngày sinh không hợp lệ");
  if (password && password.length < 8) errors.push("Mật khẩu mới phải có ít nhất 8 ký tự");
  if (password !== passwordConfirm) errors.push("Mật khẩu xác nhận không khớp");

  return { profile, password, errors };
}

function createApp() {
  if (!process.env.SESSION_SECRET) throw new Error("SESSION_SECRET chưa được cấu hình");

  const app = express();
  app.set("view engine", "ejs");
  app.set("views", path.join(__dirname, "..", "views"));
  app.use(express.urlencoded({ extended: false }));
  app.use(express.json());
  app.use(
    session({
      name: "bluemoon.sid",
      secret: process.env.SESSION_SECRET,
      resave: false,
      saveUninitialized: false,
      cookie: {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        maxAge: 8 * 60 * 60 * 1000,
      },
    })
  );

  app.use((req, res, next) => {
    res.locals.user = req.session.user || null;
    next();
  });

  app.get("/", (req, res) => {
    if (!req.session.user) return res.redirect("/login");
    return res.redirect(ROLE_HOME[req.session.user.role]);
  });

  app.get("/login", (req, res) => {
    if (req.session.user) return res.redirect(ROLE_HOME[req.session.user.role]);
    return res.render("login", { error: null });
  });

  app.post("/login", async (req, res) => {
    const username = String(req.body.username || "").trim().toLowerCase();
    const password = String(req.body.password || "");
    const account = await User.findOne({ username }).select("+passwordHash").lean();

    if (!account || !(await bcrypt.compare(password, account.passwordHash))) {
      return res.status(401).render("login", { error: "Tài khoản hoặc mật khẩu không chính xác" });
    }

    await new Promise((resolve, reject) => req.session.regenerate((error) => (error ? reject(error) : resolve())));
    req.session.user = {
      id: String(account._id),
      username: account.username,
      displayName: account.displayName,
      role: account.role,
    };
    return res.redirect(ROLE_HOME[account.role]);
  });

  app.post("/logout", ensureAuthenticated, (req, res, next) => {
    req.session.destroy((error) => {
      if (error) return next(error);
      res.clearCookie("bluemoon.sid");
      return res.redirect("/login");
    });
  });

  for (const role of Object.keys(ROLE_HOME)) {
    app.get(ROLE_HOME[role], ensureAuthenticated, allowRoles(role), (req, res) => {
      res.render("dashboard", { roleLabel: ROLE_LABEL[role] });
    });
  }

  app.get("/cudan/thong-tin", ensureAuthenticated, allowRoles("cudan"), async (req, res) => {
    const saved = await ResidentProfile.findOne({ userId: req.session.user.id }).lean();
    const profile = saved || {
      name: req.session.user.displayName,
      apartment: "",
      dateOfBirth: "",
      phone: "",
      email: "",
      idNumber: "",
    };
    if (profile.dateOfBirth instanceof Date) profile.dateOfBirth = profile.dateOfBirth.toISOString().slice(0, 10);
    return res.render("cudan-thong-tin", { profile, errors: [], success: null });
  });

  app.post("/cudan/capnhat-thongtin", ensureAuthenticated, allowRoles("cudan"), async (req, res) => {
    const { profile, password, errors } = validateProfile(req.body);
    if (errors.length) return res.status(400).render("cudan-thong-tin", { profile, errors, success: null });

    const data = { ...profile, dateOfBirth: profile.dateOfBirth ? new Date(profile.dateOfBirth) : null };
    const saved = await ResidentProfile.findOneAndUpdate(
      { userId: req.session.user.id },
      { ...data, userId: req.session.user.id },
      { new: true, upsert: true, runValidators: true }
    ).lean();

    const userUpdate = { displayName: profile.name };
    if (password) userUpdate.passwordHash = await bcrypt.hash(password, 12);
    await User.findByIdAndUpdate(req.session.user.id, userUpdate, { runValidators: true });
    req.session.user.displayName = profile.name;
    saved.dateOfBirth = saved.dateOfBirth ? saved.dateOfBirth.toISOString().slice(0, 10) : "";
    return res.render("cudan-thong-tin", { profile: saved, errors: [], success: "Cập nhật thông tin thành công" });
  });

  app.use((req, res) => res.status(404).send("Không tìm thấy trang"));
  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    console.error(error);
    return res.status(500).send("Đã xảy ra lỗi hệ thống");
  });

  return app;
}

async function start() {
  await connectDatabase();
  const port = Number(process.env.PORT) || 5000;
  createApp().listen(port, () => console.log(`BlueMoon Apartment chạy tại http://localhost:${port}`));
}

if (require.main === module) {
  start().catch((error) => {
    console.error("Không thể khởi động ứng dụng:", error.message);
    process.exitCode = 1;
  });
}

module.exports = { createApp, ensureAuthenticated, allowRoles, validateProfile };
