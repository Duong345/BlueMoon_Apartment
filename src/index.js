require('dotenv').config();
const express = require("express");
const path = require("path");
const session = require('express-session');
const puppeteer = require('puppeteer'); 
const PDFDocument = require('pdfkit');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcrypt');
const mongoose = require('mongoose');
const crypto = require('crypto');
const SECRET = 'my-jwt-secret';
const {
    connectDatabase,
    UserCollection, 
    ApartmentCollection, 
    ResidentCollection, 
    PaymentCollection,
    NoticeCollection,
    KhoanThuCollection,
    HoKhauCollection,
    NhanKhauCollection,
    TamTruCollection,
    TamVangCollection,
    BienDoiNhanKhauCollection,
    NopTienCollection,
    MaintenanceStaffCollection,
    FeedbackCollection
} = require('./config');
const {
    authenticateResident, startResidentSession, ensureCuDan, getResidentProfile, updateResidentProfile
} = require('./resident-accounts');
const {
    findResidentPayments, loadResidentFeeActivity, recordResidentPayment, findResidentFeedback, submitResidentFeedback
} = require('./resident-activity');

const app = express();

// Session configuration
app.use(session({
    secret: 'apartment-management-secret-key', 
    resave: false, 
    saveUninitialized: true, 
    cookie: { secure: false },
    name: 'apartment_session'
}));

// Middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static("public"));

// View engine
app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "../views"));

// Tài khoản đã xóa hoặc đổi quyền không được tiếp tục dùng phiên cũ.
app.use(async (req, res, next) => {
    if (!req.session.userId || !mongoose.isValidObjectId(req.session.userId)) return next();
    try {
        const user = await UserCollection.findById(req.session.userId).select('role').lean();
        if (user && user.role === req.session.role) return next();
        return req.session.destroy(() => res.redirect('/login'));
    } catch (error) {
        return next(error);
    }
});

// Make user info available to all views and set current path
app.use((req, res, next) => {
    // Add the current path to res.locals
    res.locals.path = req.path;
    
    // Add user info to res.locals
    res.locals.user = {
        name: req.session.name || null,
        role: req.session.role || null,
        id: req.session.userId || null
    };
    
    next();
});

app.get("/", async (req, res) => {
    try {
        if (req.session.userId) {
            const dashboard = req.session.role === 'cudan' ? '/cudan/dashboard' : '/admin/dashboard';
            return res.redirect(dashboard);
        } else {
            res.render("home");
        }
    } catch (error) {
        console.error("Error loading home page:", error);
        res.status(500).send("Error loading page");
    }
});

app.get("/login", (req, res) => {
    res.render("login");
});
app.get("/api/login", (req, res) => {
    const { username, password } = req.query;

    let user = null;

    if (username === "ketoan" && password === "123456789") {
        user = { id: "1", name: "admin", role: "admin" };
    } else if (username === "totruong" && password === "123456789") {
        user = { id: "3", name: "toquan", role: "toquan" };
    }

    if (user) {
        const token = jwt.sign(user, SECRET, { expiresIn: "1h" });
        return res.json({ token });
    } else {
        return res.status(401).json({ error: "Invalid credentials" });
    }
});

app.post("/login", async (req, res) => {
    try {
        const { username, password } = req.body;

        if(username === "ketoan" && password === "123456789") {
            // Set session data
            req.session.name = "admin";
            req.session.role = "admin";
            req.session.userId = "1";
            
            return res.redirect("/admin/dashboard");
        } 
        else if(username === "totruong" && password === "123456789") {
            // Tổ trưởng/Tổ phó account
            req.session.name = "toquan";
            req.session.role = "toquan";
            req.session.userId = "3";
            
            return res.redirect("/toquan/dashboard");
        } 
        else if(username === "topho" && password === "123456789") {
            // Tổ trưởng/Tổ phó account
            req.session.name = "topho";
            req.session.role = "topho";
            req.session.userId = "4";
            
            return res.redirect("/topho/dashboard");
        } 
        else if(username === "cudan1" && password === "123456789") {
            req.session.name = "cudan";
            req.session.role = "cudan";
            req.session.userId = "10";
            
            return res.redirect("/cudan/dashboard");
        } 
        const residentUser = await authenticateResident(username, password);
        if (residentUser) {
            await startResidentSession(req, residentUser);
            return res.redirect('/cudan/dashboard');
        }
        if (typeof username === 'string' && typeof password === 'string') {
            const staff = await UserCollection.findOne({ username: username.trim().toLowerCase(), role: { $in: ['admin', 'topho'] } });
            if (staff && await bcrypt.compare(password, staff.password)) {
                await startResidentSession(req, staff);
                return res.redirect(staff.role === 'topho' ? '/topho/dashboard' : '/admin/dashboard');
            }
        }

        return res.render("login", { error: "Tài khoản hoặc mật khẩu không chính xác" });
    } catch (error) {
        console.error("Login error:", error);
        res.status(500).render("login", { error: "Login error" });
    }
});
app.post("/api/login", async (req, res) => {
    const { username, password } = req.body;

    let user = null;

    if (username === "ketoan" && password === "123456789") {
        user = { id: "1", name: "admin", role: "admin" };
    } else if (username === "totruong" && password === "123456789") {
        user = { id: "3", name: "toquan", role: "toquan" };
    } else {
        try {
            const residentUser = await authenticateResident(username, password);
            if (residentUser) {
                await startResidentSession(req, residentUser);
                user = { id: residentUser.id, name: residentUser.name, role: residentUser.role };
            } else if (typeof username === 'string' && typeof password === 'string') {
                const staff = await UserCollection.findOne({ username: username.trim().toLowerCase(), role: { $in: ['admin', 'topho'] } });
                if (staff && await bcrypt.compare(password, staff.password)) {
                    await startResidentSession(req, staff);
                    user = { id: staff.id, name: staff.name, role: staff.role };
                }
            }
        } catch (error) {
            console.error("API login error:", error);
            return res.status(500).json({ error: "Login error" });
        }
    }

    if (user) {
        const token = jwt.sign(user, SECRET, { expiresIn: '1h' });
        return res.json({ token });
    } else {
        return res.status(401).json({ error: "Invalid credentials" });
    }
});

app.get("/api/admin/dashboard", ensureAuthenticated, ensureAdmin, async (req, res) => {
    try {
        console.log("API Dashboard request from user:", req.session.name);

        // Tạo JWT token cho user hiện tại
        const tokenPayload = {
            userId: req.session.userId,
            name: req.session.name,
            role: req.session.role,
            sessionId: req.sessionID,
            iat: Math.floor(Date.now() / 1000),
            exp: Math.floor(Date.now() / 1000) + (24 * 60 * 60) // 24 hours
        };
        
        const token = jwt.sign(tokenPayload, SECRET);
        
        // Get basic statistics
        const totalApartments = await ApartmentCollection.countDocuments();
        const totalResidents = await ResidentCollection.countDocuments();
        const totalKhoanThu = await KhoanThuCollection.countDocuments();
        const totalPayments = await NopTienCollection.countDocuments();
        
        // Get payment lists
        const khoanThuList = await KhoanThuCollection.find();
        const nopTienList = await NopTienCollection.find().populate('khoanThu');
        
        // Calculate simple payment percentage
        const paymentPercentage = totalApartments > 0 
            ? ((totalPayments / totalApartments) * 100).toFixed(1) 
            : 0;
        
        // Count unique paying households
        const payingHouseholds = new Set();
        nopTienList.forEach(payment => {
            if (payment.canHo) {
                payingHouseholds.add(payment.canHo);
            }
        });
        const unpaidHouseholds = Math.max(0, totalApartments - payingHouseholds.size);
        
        // Monthly payments for chart (simplified)
        const monthlyData = [];
        const today = new Date();
        
        for (let i = 6; i >= 0; i--) {
            const month = new Date(today.getFullYear(), today.getMonth() - i, 1);
            const nextMonth = new Date(today.getFullYear(), today.getMonth() - i + 1, 1);
            const monthLabel = `T${month.getMonth() + 1}/${month.getFullYear()}`;
            
            const monthPayments = nopTienList.filter(payment => {
                const paymentDate = new Date(payment.ngayNop);
                return paymentDate >= month && paymentDate < nextMonth;
            });
            
            const monthTotal = monthPayments.reduce((sum, p) => sum + p.soTien, 0);
            
            monthlyData.push({
                month: monthLabel,
                paid: Math.round(monthTotal / 1000000) || 0,
                count: monthPayments.length
            });
        }
        
        // Payment breakdown
        const paymentBreakdown = {
            onTime: nopTienList.filter(p => p.trangThai === 'on-time').length,
            late: nopTienList.filter(p => p.trangThai === 'late').length,
            unpaid: unpaidHouseholds,
            partial: nopTienList.filter(p => p.trangThai === 'partial').length
        };
        
        // Recent activities
        const recentActivities = [];
        
        // Recent payments
        const recentPayments = await NopTienCollection.find()
            .populate('khoanThu')
            .sort({ ngayNop: -1 })
            .limit(5);
            
        recentPayments.forEach(payment => {
            recentActivities.push({
                type: 'payment_received',
                title: `Thanh toán từ ${payment.canHo}`,
                description: `${payment.tenNguoiNop} - ${payment.soTien.toLocaleString('vi-VN')} VNĐ`,
                time: payment.ngayNop,
                timeFormatted: new Date(payment.ngayNop).toLocaleDateString('vi-VN'),
                icon: 'fa-check-circle',
                color: 'success'
            });
        });
        
        // Recent khoan thu
        const recentKhoanThu = await KhoanThuCollection.find()
            .sort({ ngayTao: -1 })
            .limit(3);
            
        recentKhoanThu.forEach(kt => {
            recentActivities.push({
                type: 'khoan_thu_created',
                title: `Tạo khoản thu: ${kt.tenKhoanThu}`,
                description: `Số tiền: ${kt.soTien.toLocaleString('vi-VN')} VNĐ`,
                time: kt.ngayTao,
                timeFormatted: new Date(kt.ngayTao).toLocaleDateString('vi-VN'),
                icon: 'fa-plus-circle',
                color: 'primary'
            });
        });
        
        // Sort by time
        recentActivities.sort((a, b) => new Date(b.time) - new Date(a.time));
        
        // Financial summary
        const totalRevenue = nopTienList.reduce((sum, payment) => sum + payment.soTien, 0);
        
        // Response data với TOKEN
        const dashboardData = {
            success: true,
            timestamp: new Date().toISOString(),
            
            // ✅ THÊM TOKEN VÀO ĐÂY
            auth: {
                token: token,
                tokenType: "Bearer",
                expiresIn: 86400, // 24 hours in seconds
                user: {
                    id: req.session.userId,
                    name: req.session.name,
                    role: req.session.role,
                    sessionId: req.sessionID
                },
                issuedAt: new Date().toISOString(),
                expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()
            },
            
            data: {
                statistics: {
                    totalApartments: totalApartments || 0,
                    totalResidents: totalResidents || 0,
                    paymentPercentage: parseFloat(paymentPercentage),
                    unpaidHouseholds: unpaidHouseholds || 0,
                    totalKhoanThu: totalKhoanThu || 0,
                    totalPayments: totalPayments || 0
                },
                
                financial: {
                    totalRevenue,
                    thisMonthRevenue: monthlyData[monthlyData.length - 1]?.paid * 1000000 || 0,
                    averagePayment: totalPayments > 0 ? Math.round(totalRevenue / totalPayments) : 0,
                    currency: 'VND'
                },
                
                charts: {
                    monthlyPayments: monthlyData,
                    paymentBreakdown: paymentBreakdown
                },
                
                recentActivities: recentActivities.slice(0, 8),
                
                metadata: {
                    lastUpdated: new Date().toISOString(),
                    dataSource: 'database',
                    requestId: Math.random().toString(36).substr(2, 9),
                    serverTime: new Date().toISOString()
                }
            }
        };
        
        console.log("Dashboard API response with token prepared successfully");
        console.log("Token generated for user:", req.session.name);
        
        res.json(dashboardData);
        
    } catch (error) {
        console.error("Dashboard API error:", error);
        res.status(500).json({
            success: false,
            error: "Error loading dashboard data",
            message: error.message,
            timestamp: new Date().toISOString()
        });
    }
});


// Logout
app.get("/logout", (req, res) => {
    req.session.destroy((err) => {
        if (err) {
            console.error("Logout error:", err);
            return res.status(500).send("Error during logout");
        }
        res.redirect("/login");
    });
});

app.get("/admin/dashboard", ensureAuthenticated, ensureAdmin, async (req, res) => {
    try {
        // Get real statistics from database
        const totalApartments = await ApartmentCollection.countDocuments();
        const totalResidents = await ResidentCollection.countDocuments();
        
        // Get payment stats
        const khoanThuList = await KhoanThuCollection.find();
        const nopTienList = await NopTienCollection.find();
        
        // Calculate payment percentage
        let totalPaymentsExpected = 0;
        let totalPaymentsReceived = 0;
        let paymentPercentage = 0;
        let unpaidHouseholds = 0;
        
        if (khoanThuList.length > 0) {
            // For mandatory payments only (loaiKhoanThu === 0)
            const mandatoryPayments = khoanThuList.filter(kt => kt.loaiKhoanThu === 0);
            
            if (mandatoryPayments.length > 0) {
                totalPaymentsExpected = mandatoryPayments.length * totalApartments;
                
                // Count unique apartment-payment combinations
                const uniquePayments = new Set();
                nopTienList.forEach(payment => {
                    // Find the khoanThu document
                    const khoanThuId = payment.khoanThu.toString();
                    const khoanThu = khoanThuList.find(kt => kt._id.toString() === khoanThuId);
                    
                    // Only count mandatory payments
                    if (khoanThu && khoanThu.loaiKhoanThu === 0) {
                        uniquePayments.add(`${payment.canHo || 'unknown'}-${khoanThuId}`);
                    }
                });
                
                totalPaymentsReceived = uniquePayments.size;
            }
            
            // Calculate percentages
            paymentPercentage = totalPaymentsExpected > 0 
                ? ((totalPaymentsReceived / totalPaymentsExpected) * 100).toFixed(1) 
                : 0;
                
            // Calculate unpaid households
            const uniquePayingHouseholds = new Set();
            nopTienList.forEach(payment => {
                if (payment.canHo) {
                    uniquePayingHouseholds.add(payment.canHo);
                }
            });
            
            unpaidHouseholds = totalApartments - uniquePayingHouseholds.size;
        }
        
        // Ensure we have reasonable values even if calculation returns zero
        paymentPercentage = paymentPercentage > 0 ? paymentPercentage : '0.0';
        unpaidHouseholds = unpaidHouseholds >= 0 ? unpaidHouseholds : 0;
        
        // Get monthly payment history for chart
        // This will group payments by month and calculate totals
        const monthlyPaymentsMap = new Map();
        
        // Define last 7 months for chart
        const today = new Date();
        for (let i = 6; i >= 0; i--) {
            const month = new Date(today.getFullYear(), today.getMonth() - i, 1);
            const monthLabel = `T${month.getMonth() + 1}/${month.getFullYear()}`;
            monthlyPaymentsMap.set(monthLabel, { paid: 0, total: 0 });
        }
        
        // Process actual payments
        nopTienList.forEach(payment => {
            const date = new Date(payment.ngayNop);
            const monthLabel = `T${date.getMonth() + 1}/${date.getFullYear()}`;
            
            if (monthlyPaymentsMap.has(monthLabel)) {
                const monthData = monthlyPaymentsMap.get(monthLabel);
                monthData.paid += payment.soTien;
                monthlyPaymentsMap.set(monthLabel, monthData);
            }
        });
        
        // Convert to array for the template
        const monthlyData = Array.from(monthlyPaymentsMap, ([month, data]) => ({
            month,
            paid: Math.round(data.paid / 1000), // Convert to thousands for better display
            total: 30 // Placeholder, you can calculate this based on your data
        }));
        
        // Get payment status breakdown for pie chart
        const now = new Date();
        const onTimeCount = nopTienList.filter(p => p.trangThai === 'on-time').length;
        const lateCount = nopTienList.filter(p => p.trangThai === 'late').length;
        const partialCount = nopTienList.filter(p => p.trangThai === 'partial').length;
        
        const paymentBreakdown = {
            onTime: onTimeCount || 40,
            late: lateCount || 30,
            unpaid: unpaidHouseholds || 10,
            exempt: 20 // Placeholder, you might need to calculate this differently
        };
        
        res.render("admin-dashboard", {
            totalApartments: totalApartments || 245,
            totalResidents: totalResidents || 789,
            paymentPercentage,
            unpaidHouseholds,
            monthlyData,
            paymentBreakdown
        });
    } catch (error) {
        console.error("Dashboard error:", error);
        res.status(500).send("Error loading dashboard: " + error.message);
    }
});
app.get("/api/khoan-thu", ensureAuthenticated, ensureAdmin, async (req, res) => {
    try {
        const khoanThuList = await KhoanThuCollection.find().sort({ ngayTao: -1 });
        res.json(khoanThuList);
    } catch (error) {
        console.error("Error fetching khoan thu:", error);
        res.status(500).json({ error: "Error fetching khoan thu list" });
    }
});

// API route để lấy chi tiết một khoản thu
app.get("/api/khoan-thu/:id", ensureAuthenticated, ensureAdmin, async (req, res) => {
    try {
        const khoanThu = await KhoanThuCollection.findById(req.params.id);
        if (!khoanThu) {
            return res.status(404).json({ error: "Khoản thu không tồn tại" });
        }
        res.json(khoanThu);
    } catch (error) {
        console.error("Error fetching khoan thu:", error);
        res.status(500).json({ error: "Error fetching khoan thu details" });
    }
});
app.get("/khoan-thu/create", ensureAuthenticated, ensureAdmin, (req, res) => {
    res.render("create-khoan-thu");
});
app.get("/khoan-thu", ensureAuthenticated, ensureAdmin, async (req, res) => {
    try {
        res.redirect("/khoan-thu/create");
    } catch (error) {
        console.error("Error redirecting to khoan thu:", error);
        res.status(500).send("Error processing your request");
    }
});
app.post("/khoan-thu/:id/edit", ensureAuthenticated, ensureAdmin, async (req, res) => {
    try {
        const { maKhoanThu, tenKhoanThu, soTien, loaiKhoanThu, ngayTao, hanThanhToan, moTa } = req.body;
        
        // Validate inputs
        if (!maKhoanThu || !tenKhoanThu || !soTien) {
            return res.status(400).json({ 
                error: "Vui lòng điền đầy đủ thông tin bắt buộc"
            });
        }
        
        // Check if maKhoanThu already exists (excluding current record)
        const existingKhoanThu = await KhoanThuCollection.findOne({ 
            maKhoanThu, 
            _id: { $ne: req.params.id } 
        });
        
        if (existingKhoanThu) {
            return res.status(400).json({ 
                error: "Mã khoản thu đã tồn tại"
            });
        }
        
        // Parse dates
        let parsedNgayTao = new Date();
        if (ngayTao) {
            if (ngayTao.includes('/')) {
                const [day, month, year] = ngayTao.split('/');
                parsedNgayTao = new Date(year, month - 1, day);
            } else {
                const dateAttempt = new Date(ngayTao);
                if (!isNaN(dateAttempt.getTime())) {
                    parsedNgayTao = dateAttempt;
                }
            }
        }
        
        let parsedHanThanhToan = null;
        if (hanThanhToan) {
            if (hanThanhToan.includes('/')) {
                const [day, month, year] = hanThanhToan.split('/');
                parsedHanThanhToan = new Date(year, month - 1, day);
            } else {
                const dateAttempt = new Date(hanThanhToan);
                if (!isNaN(dateAttempt.getTime())) {
                    parsedHanThanhToan = dateAttempt;
                }
            }
        }
        
        // Update khoản thu
        const updatedKhoanThu = await KhoanThuCollection.findByIdAndUpdate(
            req.params.id,
            {
                maKhoanThu,
                tenKhoanThu,
                soTien: parseFloat(soTien),
                loaiKhoanThu: parseInt(loaiKhoanThu || 0),
                ngayTao: parsedNgayTao,
                hanThanhToan: parsedHanThanhToan,
                moTa: moTa || ""
            },
            { new: true }
        );
        
        if (!updatedKhoanThu) {
            return res.status(404).json({ error: "Khoản thu không tồn tại" });
        }
        
        res.json({ success: true, data: updatedKhoanThu });
    } catch (error) {
        console.error("Error updating khoan thu:", error);
        res.status(500).json({ error: "Lỗi khi cập nhật khoản thu: " + error.message });
    }
});

// Route xóa khoản thu
app.delete("/khoan-thu/:id/delete", ensureAuthenticated, ensureAdmin, async (req, res) => {
    try {
        console.log("DELETE request received for ID:", req.params.id);
        
        const khoanThu = await KhoanThuCollection.findById(req.params.id);
        
        if (!khoanThu) {
            console.log("Khoan thu not found for ID:", req.params.id);
            return res.status(404).json({ error: "Khoản thu không tồn tại" });
        }
        
        console.log("Found khoan thu:", khoanThu.tenKhoanThu);
        
        // Check if there are any payments related to this khoản thu
        const relatedPayments = await NopTienCollection.countDocuments({ khoanThu: req.params.id });
        console.log("Related payments count:", relatedPayments);
        
        if (relatedPayments > 0) {
            return res.status(400).json({ 
                error: `Không thể xóa khoản thu này vì đã có ${relatedPayments} giao dịch thanh toán liên quan. Vui lòng xóa các giao dịch trước khi xóa khoản thu.` 
            });
        }
        
        // Delete the khoản thu
        const deletedKhoanThu = await KhoanThuCollection.findByIdAndDelete(req.params.id);
        console.log("Deleted khoan thu:", deletedKhoanThu ? "Success" : "Failed");
        
        if (!deletedKhoanThu) {
            return res.status(500).json({ error: "Không thể xóa khoản thu" });
        }
        
        res.json({ success: true, message: "Xóa khoản thu thành công" });
    } catch (error) {
        console.error("Error deleting khoan thu:", error);
        res.status(500).json({ error: "Lỗi khi xóa khoản thu: " + error.message });
    }
});
app.post("/khoan-thu/create", ensureAuthenticated, ensureAdmin, async (req, res) => {
    try {
        const { maKhoanThu, tenKhoanThu, soTien, loaiKhoanThu, ngayTao, hanThanhToan, moTa } = req.body;
        
        // Validate inputs
        if (!maKhoanThu || !tenKhoanThu || !soTien) {
            // Check if this is an AJAX request
            if (req.headers['content-type'] === 'application/x-www-form-urlencoded' && !req.headers.referer?.includes('create')) {
                return res.status(400).json({ 
                    error: "Vui lòng điền đầy đủ thông tin bắt buộc"
                });
            }
            
            return res.render("create-khoan-thu", { 
                error: "Vui lòng điền đầy đủ thông tin bắt buộc",
                formData: req.body
            });
        }
        
        // Check if maKhoanThu already exists
        const existingKhoanThu = await KhoanThuCollection.findOne({ maKhoanThu });
        if (existingKhoanThu) {
            if (req.headers['content-type'] === 'application/x-www-form-urlencoded' && !req.headers.referer?.includes('create')) {
                return res.status(400).json({ 
                    error: "Mã khoản thu đã tồn tại"
                });
            }
            
            return res.render("create-khoan-thu", { 
                error: "Mã khoản thu đã tồn tại",
                formData: req.body
            });
        }
        
        // Parse date strings properly
        let parsedNgayTao = new Date();
        if (ngayTao) {
            if (ngayTao.includes('/')) {
                const [day, month, year] = ngayTao.split('/');
                parsedNgayTao = new Date(year, month - 1, day);
            } else {
                const dateAttempt = new Date(ngayTao);
                if (!isNaN(dateAttempt.getTime())) {
                    parsedNgayTao = dateAttempt;
                }
            }
        }
        
        let parsedHanThanhToan = null;
        if (hanThanhToan) {
            if (hanThanhToan.includes('/')) {
                const [day, month, year] = hanThanhToan.split('/');
                parsedHanThanhToan = new Date(year, month - 1, day);
            } else {
                const dateAttempt = new Date(hanThanhToan);
                if (!isNaN(dateAttempt.getTime())) {
                    parsedHanThanhToan = dateAttempt;
                }
            }
        }
        
        // Create new khoản thu
        const newKhoanThu = new KhoanThuCollection({
            maKhoanThu,
            tenKhoanThu,
            soTien: parseFloat(soTien),
            loaiKhoanThu: parseInt(loaiKhoanThu || 0),
            ngayTao: parsedNgayTao,
            hanThanhToan: parsedHanThanhToan,
            moTa: moTa || ""
        });
        
        await newKhoanThu.save();
        
        // Return JSON for AJAX requests
        if (req.headers['content-type'] === 'application/x-www-form-urlencoded' && !req.headers.referer?.includes('create')) {
            return res.json({ success: true, data: newKhoanThu });
        }
        
        // Redirect for form submission
        res.redirect("/khoan-thu/create?success=1");
    } catch (error) {
        console.error("Error creating khoản thu:", error);
        
        if (req.headers['content-type'] === 'application/x-www-form-urlencoded' && !req.headers.referer?.includes('create')) {
            return res.status(500).json({ error: "Lỗi khi tạo khoản thu: " + error.message });
        }
        
        res.render("create-khoan-thu", { 
            error: "Lỗi khi tạo khoản thu: " + error.message,
            formData: req.body
        });
    }
});

// Thu phí routes
app.get("/thu-phi", ensureAuthenticated, ensureAdmin, async (req, res) => {
    try {
        // Get all khoản thu for dropdown, sorted by newest first
        const khoanThuList = await KhoanThuCollection.find().sort({ ngayTao: -1 });
        
        res.render("thu-phi", { khoanThuList });
    } catch (error) {
        console.error("Error loading thu phí form:", error);
        res.status(500).send("Error loading thu phí form");
    }
});
app.post("/thu-phi/create", ensureAuthenticated, ensureAdmin, async (req, res) => {
    try {
        const { tenKhoanThu, tenNguoiNop, ngayNop, paymentMethod, canHo } = req.body;
        
        // Validate inputs
        if (!tenKhoanThu || !tenNguoiNop || !ngayNop || !canHo) {
            // Get khoản thu list for re-rendering the form
            const khoanThuList = await KhoanThuCollection.find().sort({ ngayTao: -1 });
            
            return res.render("thu-phi", { 
                error: "Vui lòng điền đầy đủ thông tin bắt buộc",
                formData: req.body,
                khoanThuList
            });
        }
        
        // Get the khoản thu details
        const khoanThu = await KhoanThuCollection.findById(tenKhoanThu);
        if (!khoanThu) {
            const khoanThuList = await KhoanThuCollection.find().sort({ ngayTao: -1 });
            return res.render("thu-phi", { 
                error: "Không tìm thấy khoản thu",
                formData: req.body,
                khoanThuList
            });
        }
        
        // Check if this person already paid for this khoản thu
        const existingPayment = await NopTienCollection.findOne({ 
            khoanThu: tenKhoanThu,
            canHo: canHo
        });
        
        if (existingPayment) {
            const khoanThuList = await KhoanThuCollection.find().sort({ ngayTao: -1 });
            return res.render("thu-phi", { 
                error: "Căn hộ này đã nộp khoản phí này!",
                formData: req.body,
                khoanThuList
            });
        }
        
        // Parse date properly
        let paymentDate;
        if (ngayNop.includes('/')) {
            const [day, month, year] = ngayNop.split('/');
            paymentDate = new Date(year, month - 1, day);
        } else {
            paymentDate = new Date(ngayNop);
        }
        
        // Determine payment status
        let paymentStatus = 'on-time';
        if (khoanThu.hanThanhToan && paymentDate > khoanThu.hanThanhToan) {
            paymentStatus = 'late';
        }
        
        // Create new payment record
        const newPayment = new NopTienCollection({
            khoanThu: tenKhoanThu,
            tenNguoiNop,
            ngayNop: paymentDate,
            soTien: khoanThu.soTien,
            phuongThucThanhToan: paymentMethod || "cash",
            nguoiThu: req.session.name,
            canHo: canHo,
            trangThai: paymentStatus
        });
        
        await newPayment.save();
        
        res.redirect("/thong-ke");
    } catch (error) {
        console.error("Error processing payment:", error);
        const khoanThuList = await KhoanThuCollection.find().sort({ ngayTao: -1 });
        res.render("thu-phi", { 
            error: "Lỗi khi xử lý thu phí: " + error.message,
            formData: req.body,
            khoanThuList
        });
    }
});

app.get("/thong-ke", ensureAuthenticated, ensureAdmin, async (req, res) => {
    try {
        // Get all payments with related khoản thu info - sort by newest first
        const payments = await NopTienCollection.find()
            .populate('khoanThu')
            .sort({ ngayNop: -1 }); // -1 sorts in descending order (newest first)
        
        // Format the data for the template
        const formattedPayments = payments.map(payment => {
            return {
                id: payment._id,
                canHo: payment.canHo || 'N/A',
                tenKhoanThu: payment.khoanThu ? payment.khoanThu.tenKhoanThu : 'Unknown',
                tenNguoiNop: payment.tenNguoiNop,
                soTien: payment.soTien,
                ngayNop: payment.ngayNop,
                phuongThucThanhToan: payment.phuongThucThanhToan,
                trangThai: payment.trangThai
            };
        });
        
        res.render("thong-ke", { payments: formattedPayments });
    } catch (error) {
        console.error("Error loading statistics:", error);
        res.status(500).send("Error loading statistics: " + error.message);
    }
});
// Add this route to your index.js file
app.get("/clear-payment-data", ensureAuthenticated, ensureAdmin, async (req, res) => {
    try {
        // Delete all payment records
        await NopTienCollection.deleteMany({});
        console.log("All payment records cleared");
        res.redirect("/thong-ke");
    } catch (error) {
        console.error("Error clearing payment data:", error);
        res.status(500).send("Error clearing payment data");
    }
});
app.get("/reset-sample-data", ensureAuthenticated, ensureAdmin, async (req, res) => {
    try {
        // Clear existing sample data
        await KhoanThuCollection.deleteMany({});
        await NopTienCollection.deleteMany({});
        
        // Create new sample data
        await createSampleData();
        
        res.redirect("/admin/dashboard");
    } catch (error) {
        console.error("Error resetting sample data:", error);
        res.status(500).send("Error resetting sample data");
    }
});

// ================================
// API TỔ TRƯỞNG (TOQUAN) với TOKEN  
// ================================

// API lấy thống kê dashboard tổ trưởng
app.get("/api/toquan/dashboard", ensureAuthenticated, ensureToQuan, async (req, res) => {
    try {
        console.log("API ToQuan Dashboard request from user:", req.session.name);

        // Tạo JWT token
        const token = jwt.sign({
            userId: req.session.userId,
            name: req.session.name,
            role: req.session.role,
            sessionId: req.sessionID,
            iat: Math.floor(Date.now() / 1000),
            exp: Math.floor(Date.now() / 1000) + (24 * 60 * 60)
        }, SECRET);

        // Lấy số liệu thống kê từ database
        const totalHoKhau = await HoKhauCollection.countDocuments();
        const totalNhanKhau = await NhanKhauCollection.countDocuments();
        const totalTamTru = await TamTruCollection.countDocuments();
        const totalTamVang = await TamVangCollection.countDocuments();
        
        // Thống kê giới tính
        const maleCount = await NhanKhauCollection.countDocuments({ gioiTinh: 'Nam' });
        const femaleCount = await NhanKhauCollection.countDocuments({ gioiTinh: 'Nữ' });
        
        // Lấy dữ liệu biến đổi nhân khẩu gần đây
        const recentChanges = await BienDoiNhanKhauCollection.find()
            .sort({ ngayThayDoi: -1 })
            .limit(5)
            .populate('nhanKhau')
            .populate('hoKhau');

        res.json({
            success: true,
            timestamp: new Date().toISOString(),
            auth: {
                token: token,
                tokenType: "Bearer",
                expiresIn: 86400,
                user: {
                    id: req.session.userId,
                    name: req.session.name,
                    role: req.session.role
                }
            },
            data: {
                statistics: {
                    totalHoKhau,
                    totalNhanKhau,
                    totalTamTru,
                    totalTamVang,
                    maleCount,
                    femaleCount,
                    malePercentage: totalNhanKhau > 0 ? ((maleCount / totalNhanKhau) * 100).toFixed(1) : 0,
                    femalePercentage: totalNhanKhau > 0 ? ((femaleCount / totalNhanKhau) * 100).toFixed(1) : 0
                },
                recentChanges: recentChanges.map(change => ({
                    _id: change._id,
                    loaiThayDoi: change.loaiThayDoi,
                    noiDung: change.noiDung,
                    ngayThayDoi: change.ngayThayDoi,
                    nguoiThucHien: change.nguoiThucHien,
                    nhanKhau: change.nhanKhau ? {
                        hoTen: change.nhanKhau.hoTen,
                        gioiTinh: change.nhanKhau.gioiTinh
                    } : null,
                    hoKhau: change.hoKhau ? {
                        soHoKhau: change.hoKhau.soHoKhau,
                        hoTenChuHo: change.hoKhau.hoTenChuHo
                    } : null
                }))
            }
        });
        
    } catch (error) {
        console.error("ToQuan Dashboard API error:", error);
        res.status(500).json({
            success: false,
            error: "Error loading dashboard data",
            message: error.message
        });
    }
});

// API lấy danh sách hộ khẩu và nhân khẩu
app.get("/api/toquan/hokhau-nhankhau", ensureAuthenticated, ensureToQuan, async (req, res) => {
    try {
        const token = jwt.sign({
            userId: req.session.userId,
            name: req.session.name,
            role: req.session.role,
            iat: Math.floor(Date.now() / 1000),
            exp: Math.floor(Date.now() / 1000) + (24 * 60 * 60)
        }, SECRET);

        // Lấy danh sách hộ khẩu với thành viên
        const hokhauList = await HoKhauCollection.find().sort({ soHoKhau: 1 });
        const hokhauWithMembers = [];
        
        for (const hokhau of hokhauList) {
            const memberCount = await NhanKhauCollection.countDocuments({ hoKhau: hokhau._id });
            const members = await NhanKhauCollection.find({ hoKhau: hokhau._id }).sort({ quanHeVoiChuHo: 1 });
            
            hokhauWithMembers.push({
                _id: hokhau._id,
                soHoKhau: hokhau.soHoKhau,
                hoTenChuHo: hokhau.hoTenChuHo,
                diaChi: hokhau.diaChi,
                ngayLamHoKhau: hokhau.ngayLamHoKhau,
                khuVuc: hokhau.khuVuc,
                ghiChu: hokhau.ghiChu,
                memberCount,
                members: members.map(member => ({
                    _id: member._id,
                    hoTen: member.hoTen,
                    gioiTinh: member.gioiTinh,
                    ngaySinh: member.ngaySinh,
                    quanHeVoiChuHo: member.quanHeVoiChuHo,
                    cccd: member.cccd,
                    ngheNghiep: member.ngheNghiep
                }))
            });
        }
        
        // Lấy tất cả nhân khẩu
        const nhankhauList = await NhanKhauCollection.find()
            .populate('hoKhau')
            .sort({ hoTen: 1 });

        res.json({
            success: true,
            timestamp: new Date().toISOString(),
            auth: {
                token: token,
                tokenType: "Bearer",
                expiresIn: 86400
            },
            data: {
                hokhauList: hokhauWithMembers,
                nhankhauList: nhankhauList.map(nk => ({
                    _id: nk._id,
                    hoTen: nk.hoTen,
                    gioiTinh: nk.gioiTinh,
                    ngaySinh: nk.ngaySinh,
                    cccd: nk.cccd,
                    ngheNghiep: nk.ngheNghiep,
                    quanHeVoiChuHo: nk.quanHeVoiChuHo,
                    hoKhau: nk.hoKhau ? {
                        soHoKhau: nk.hoKhau.soHoKhau,
                        hoTenChuHo: nk.hoKhau.hoTenChuHo
                    } : null
                })),
                statistics: {
                    totalHoKhau: hokhauList.length,
                    totalNhanKhau: nhankhauList.length
                }
            }
        });
        
    } catch (error) {
        console.error("HoKhau-NhanKhau API error:", error);
        res.status(500).json({
            success: false,
            error: "Error loading household data"
        });
    }
});

// API tạo hộ khẩu mới
app.post("/api/toquan/hokhau/create", ensureAuthenticated, ensureToQuan, async (req, res) => {
    try {
        const { soHoKhau, hoTenChuHo, diaChi, ngayLamHoKhau, khuVuc, ghiChu, ngaySinhChuHo, gioiTinhChuHo } = req.body;
        const ngaySinh = new Date(ngaySinhChuHo);

        if (!soHoKhau || !hoTenChuHo || !diaChi || !ngaySinhChuHo || isNaN(ngaySinh.getTime()) || !['Nam', 'Nữ'].includes(gioiTinhChuHo)) {
            return res.status(400).json({
                success: false,
                error: "Vui lòng điền đầy đủ thông tin bắt buộc"
            });
        }
        
        // Kiểm tra số hộ khẩu đã tồn tại
        const existingHoKhau = await HoKhauCollection.findOne({ soHoKhau });
        if (existingHoKhau) {
            return res.status(400).json({
                success: false,
                error: "Số hộ khẩu đã tồn tại"
            });
        }
        
        // Parse date
        let parsedDate = new Date();
        if (ngayLamHoKhau && ngayLamHoKhau.includes('/')) {
            const [day, month, year] = ngayLamHoKhau.split('/');
            parsedDate = new Date(year, month - 1, day);
        }
        
        // Tạo hộ khẩu mới
        const newHoKhau = new HoKhauCollection({
            soHoKhau,
            hoTenChuHo,
            diaChi,
            ngayLamHoKhau: parsedDate,
            khuVuc: khuVuc || "",
            ghiChu: ghiChu || ""
        });
        
        const chuHo = new NhanKhauCollection({
            hoTen: hoTenChuHo, ngaySinh, gioiTinh: gioiTinhChuHo,
            hoKhau: newHoKhau._id, quanHeVoiChuHo: 'Chủ hộ',
            ngayDangKyThuongTru: parsedDate
        });
        await chuHo.validate();
        await newHoKhau.save();
        try {
            await chuHo.save();
        } catch (error) {
            await HoKhauCollection.deleteOne({ _id: newHoKhau._id });
            throw error;
        }

        // Ghi lại biến đổi
        const bienDoi = new BienDoiNhanKhauCollection({
            hoKhau: newHoKhau._id,
            loaiThayDoi: 'Thêm mới',
            ngayThayDoi: new Date(),
            noiDung: `Thêm mới hộ khẩu số ${soHoKhau}`,
            nguoiThucHien: req.session.name
        });
        await bienDoi.save();
        
        const token = jwt.sign({
            userId: req.session.userId,
            name: req.session.name,
            role: req.session.role,
            iat: Math.floor(Date.now() / 1000),
            exp: Math.floor(Date.now() / 1000) + (24 * 60 * 60)
        }, SECRET);
        
        res.json({
            success: true,
            message: "Tạo hộ khẩu thành công",
            token: token,
            data: newHoKhau
        });
        
    } catch (error) {
        console.error("Error creating household:", error);
        res.status(500).json({
            success: false,
            error: "Lỗi khi tạo hộ khẩu"
        });
    }
});

// API tạo nhân khẩu mới
app.post("/api/toquan/nhankhau/create", ensureAuthenticated, ensureToQuan, async (req, res) => {
    try {
        const { 
            hoTen, biDanh, ngaySinh, gioiTinh, noiSinh, nguyenQuan, 
            danToc, tonGiao, ngheNghiep, noiLamViec, cccd, ngayCap, 
            noiCap, hoKhau, quanHeVoiChuHo, ngayDangKyThuongTru, diaChiTruoc, ghiChu 
        } = req.body;
        
        if (!hoTen || !ngaySinh || !gioiTinh || !hoKhau || !quanHeVoiChuHo) {
            return res.status(400).json({
                success: false,
                error: "Vui lòng nhập đầy đủ thông tin bắt buộc"
            });
        }
        
        // Parse dates
        let parsedNgaySinh = null;
        if (ngaySinh && ngaySinh.includes('/')) {
            const [day, month, year] = ngaySinh.split('/');
            parsedNgaySinh = new Date(year, month - 1, day);
        }
        
        let parsedNgayCap = null;
        if (ngayCap && ngayCap.includes('/')) {
            const [day, month, year] = ngayCap.split('/');
            parsedNgayCap = new Date(year, month - 1, day);
        }
        
        let parsedNgayDangKyThuongTru = new Date();
        if (ngayDangKyThuongTru && ngayDangKyThuongTru.includes('/')) {
            const [day, month, year] = ngayDangKyThuongTru.split('/');
            parsedNgayDangKyThuongTru = new Date(year, month - 1, day);
        }
        
        // Tạo nhân khẩu mới
        const newNhanKhau = new NhanKhauCollection({
            hoTen,
            biDanh: biDanh || "",
            ngaySinh: parsedNgaySinh,
            gioiTinh,
            noiSinh: noiSinh || "",
            nguyenQuan: nguyenQuan || "",
            danToc: danToc || "Kinh",
            tonGiao: tonGiao || "Không",
            ngheNghiep: ngheNghiep || "",
            noiLamViec: noiLamViec || "",
            cccd: cccd || "",
            ngayCap: parsedNgayCap,
            noiCap: noiCap || "",
            hoKhau,
            quanHeVoiChuHo,
            ngayDangKyThuongTru: parsedNgayDangKyThuongTru,
            diaChiTruoc: diaChiTruoc || "",
            ghiChu: ghiChu || ""
        });
        
        await newNhanKhau.save();
        
        // Lấy thông tin hộ khẩu và ghi lại biến đổi
        const hokhauInfo = await HoKhauCollection.findById(hoKhau);
        const bienDoi = new BienDoiNhanKhauCollection({
            nhanKhau: newNhanKhau._id,
            hoKhau: hoKhau,
            loaiThayDoi: 'Thêm mới',
            ngayThayDoi: new Date(),
            noiDung: `Thêm mới nhân khẩu ${hoTen} vào hộ khẩu số ${hokhauInfo.soHoKhau}`,
            nguoiThucHien: req.session.name
        });
        await bienDoi.save();
        
        const token = jwt.sign({
            userId: req.session.userId,
            name: req.session.name,
            role: req.session.role,
            iat: Math.floor(Date.now() / 1000),
            exp: Math.floor(Date.now() / 1000) + (24 * 60 * 60)
        }, SECRET);
        
        res.json({
            success: true,
            message: "Tạo nhân khẩu thành công",
            token: token,
            data: newNhanKhau
        });
        
    } catch (error) {
        console.error("Error creating resident:", error);
        res.status(500).json({
            success: false,
            error: "Lỗi khi tạo nhân khẩu"
        });
    }
});

// API lấy danh sách tạm trú tạm vắng
app.get("/api/toquan/tamtrutamvang", ensureAuthenticated, ensureToQuan, async (req, res) => {
    try {
        const token = jwt.sign({
            userId: req.session.userId,
            name: req.session.name,
            role: req.session.role,
            iat: Math.floor(Date.now() / 1000),
            exp: Math.floor(Date.now() / 1000) + (24 * 60 * 60)
        }, SECRET);

        const tamTruList = await TamTruCollection.find()
            .populate('nhanKhau')
            .sort({ tuNgay: -1 });
            
        const tamVangList = await TamVangCollection.find()
            .populate('nhanKhau')
            .sort({ tuNgay: -1 });

        res.json({
            success: true,
            timestamp: new Date().toISOString(),
            auth: {
                token: token,
                tokenType: "Bearer",
                expiresIn: 86400
            },
            data: {
                tamTruList: tamTruList.map(item => ({
                    _id: item._id,
                    diaChiTamTru: item.diaChiTamTru,
                    tuNgay: item.tuNgay,
                    denNgay: item.denNgay,
                    lyDo: item.lyDo,
                    trangThai: item.trangThai,
                    nhanKhau: item.nhanKhau ? {
                        hoTen: item.nhanKhau.hoTen,
                        gioiTinh: item.nhanKhau.gioiTinh,
                        cccd: item.nhanKhau.cccd
                    } : null
                })),
                tamVangList: tamVangList.map(item => ({
                    _id: item._id,
                    noiTamTru: item.noiTamTru,
                    tuNgay: item.tuNgay,
                    denNgay: item.denNgay,
                    lyDo: item.lyDo,
                    trangThai: item.trangThai,
                    nhanKhau: item.nhanKhau ? {
                        hoTen: item.nhanKhau.hoTen,
                        gioiTinh: item.nhanKhau.gioiTinh,
                        cccd: item.nhanKhau.cccd
                    } : null
                })),
                statistics: {
                    totalTamTru: tamTruList.length,
                    totalTamVang: tamVangList.length,
                    activeTamTru: tamTruList.filter(t => t.trangThai === 'Đã duyệt').length,
                    activeTamVang: tamVangList.filter(t => t.trangThai === 'Đã duyệt').length
                }
            }
        });
        
    } catch (error) {
        console.error("TamTruTamVang API error:", error);
        res.status(500).json({
            success: false,
            error: "Error loading temporary residence data"
        });
    }
});

// API lấy thống kê dân cư
app.get("/api/toquan/thongke", ensureAuthenticated, ensureToQuan, async (req, res) => {
    try {
        const token = jwt.sign({
            userId: req.session.userId,
            name: req.session.name,
            role: req.session.role,
            iat: Math.floor(Date.now() / 1000),
            exp: Math.floor(Date.now() / 1000) + (24 * 60 * 60)
        }, SECRET);

        // Thống kê tổng số
        const totalHoKhau = await HoKhauCollection.countDocuments();
        const totalNhanKhau = await NhanKhauCollection.countDocuments();
        const totalTamTru = await TamTruCollection.countDocuments({ trangThai: 'Đã duyệt' });
        const totalTamVang = await TamVangCollection.countDocuments({ trangThai: 'Đã duyệt' });
        
        // Thống kê giới tính
        const maleCount = await NhanKhauCollection.countDocuments({ gioiTinh: 'Nam' });
        const femaleCount = await NhanKhauCollection.countDocuments({ gioiTinh: 'Nữ' });
        
        // Thống kê theo độ tuổi
        const currentYear = new Date().getFullYear();
        const under18Count = await NhanKhauCollection.countDocuments({
            ngaySinh: { $gt: new Date(`${currentYear-18}-01-01`) }
        });
        const adult18to60Count = await NhanKhauCollection.countDocuments({
            ngaySinh: { 
                $lte: new Date(`${currentYear-18}-01-01`),
                $gt: new Date(`${currentYear-60}-01-01`)
            }
        });
        const over60Count = await NhanKhauCollection.countDocuments({
            ngaySinh: { $lte: new Date(`${currentYear-60}-01-01`) }
        });
        
        // Biến động nhân khẩu theo tháng (6 tháng gần nhất)
        const monthlyStats = [];
        const today = new Date();
        
        for (let i = 5; i >= 0; i--) {
            const month = new Date(today.getFullYear(), today.getMonth() - i, 1);
            const nextMonth = new Date(today.getFullYear(), today.getMonth() - i + 1, 1);
            const monthLabel = `T${month.getMonth()+1}/${month.getFullYear()}`;
            
            const changes = await BienDoiNhanKhauCollection.countDocuments({
                ngayThayDoi: {
                    $gte: month,
                    $lt: nextMonth
                }
            });
            
            monthlyStats.push({
                month: monthLabel,
                changes: changes
            });
        }

        res.json({
            success: true,
            timestamp: new Date().toISOString(),
            auth: {
                token: token,
                tokenType: "Bearer",
                expiresIn: 86400
            },
            data: {
                overview: {
                    totalHoKhau,
                    totalNhanKhau,
                    totalTamTru,
                    totalTamVang
                },
                demographics: {
                    maleCount,
                    femaleCount,
                    malePercentage: totalNhanKhau > 0 ? ((maleCount / totalNhanKhau) * 100).toFixed(1) : 0,
                    femalePercentage: totalNhanKhau > 0 ? ((femaleCount / totalNhanKhau) * 100).toFixed(1) : 0,
                    under18Count,
                    adult18to60Count,
                    over60Count,
                    under18Percentage: totalNhanKhau > 0 ? ((under18Count / totalNhanKhau) * 100).toFixed(1) : 0,
                    adult18to60Percentage: totalNhanKhau > 0 ? ((adult18to60Count / totalNhanKhau) * 100).toFixed(1) : 0,
                    over60Percentage: totalNhanKhau > 0 ? ((over60Count / totalNhanKhau) * 100).toFixed(1) : 0
                },
                monthlyStats: monthlyStats,
                charts: {
                    genderChart: [
                        { name: 'Nam', value: maleCount, color: '#007bff' },
                        { name: 'Nữ', value: femaleCount, color: '#e83e8c' }
                    ],
                    ageChart: [
                        { name: 'Dưới 18 tuổi', value: under18Count, color: '#28a745' },
                        { name: '18-60 tuổi', value: adult18to60Count, color: '#ffc107' },
                        { name: 'Trên 60 tuổi', value: over60Count, color: '#dc3545' }
                    ],
                    monthlyChart: monthlyStats
                }
            }
        });
        
    } catch (error) {
        console.error("ThongKe ToQuan API error:", error);
        res.status(500).json({
            success: false,
            error: "Error generating statistics"
        });
    }
});

// API lấy danh sách phản ánh (báo cáo)
app.get("/api/toquan/bao-cao", ensureAuthenticated, ensureToQuan, async (req, res) => {
    try {
        const { page = 1, limit = 12, status, category } = req.query;
        const skip = (parseInt(page) - 1) * parseInt(limit);
        
        // Build filter
        let filter = {};
        if (status && status !== 'all') filter.status = status;
        if (category && category !== 'all') filter.category = category;
        
        const token = jwt.sign({
            userId: req.session.userId,
            name: req.session.name,
            role: req.session.role,
            iat: Math.floor(Date.now() / 1000),
            exp: Math.floor(Date.now() / 1000) + (24 * 60 * 60)
        }, SECRET);

        // Get feedback with pagination
        const feedbackList = await FeedbackCollection.find(filter)
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(parseInt(limit));
            
        const totalCount = await FeedbackCollection.countDocuments(filter);
        const totalPages = Math.ceil(totalCount / parseInt(limit));
        
        // Count by status
        const pendingCount = await FeedbackCollection.countDocuments({ status: 'pending' });
        const inProgressCount = await FeedbackCollection.countDocuments({ status: 'in-progress' });
        const resolvedCount = await FeedbackCollection.countDocuments({ status: 'resolved' });
        const rejectedCount = await FeedbackCollection.countDocuments({ status: 'rejected' });

        res.json({
            success: true,
            timestamp: new Date().toISOString(),
            auth: {
                token: token,
                tokenType: "Bearer",
                expiresIn: 86400
            },
            data: {
                feedbackList: feedbackList.map(feedback => ({
                    _id: feedback._id,
                    resident: feedback.resident,
                    apartment: feedback.apartment,
                    title: feedback.title,
                    description: feedback.description,
                    category: feedback.category,
                    status: feedback.status,
                    createdAt: feedback.createdAt,
                    updatedAt: feedback.updatedAt,
                    response: feedback.response
                })),
                pagination: {
                    currentPage: parseInt(page),
                    totalPages: totalPages,
                    totalCount: totalCount,
                    limit: parseInt(limit)
                },
                statistics: {
                    pendingCount,
                    inProgressCount,
                    resolvedCount,
                    rejectedCount,
                    totalCount: pendingCount + inProgressCount + resolvedCount + rejectedCount
                }
            }
        });
        
    } catch (error) {
        console.error("BaoCao ToQuan API error:", error);
        res.status(500).json({
            success: false,
            error: "Error loading feedback data"
        });
    }
});

// API cập nhật phản hồi cho feedback
app.post("/api/toquan/bao-cao/respond", ensureAuthenticated, ensureToQuan, async (req, res) => {
    try {
        const { feedbackId, status, responseText } = req.body;
        
        if (!feedbackId || !status) {
            return res.status(400).json({
                success: false,
                error: "Thiếu thông tin bắt buộc"
            });
        }
        
        const feedback = await FeedbackCollection.findById(feedbackId);
        if (!feedback) {
            return res.status(404).json({
                success: false,
                error: "Phản ánh không tồn tại"
            });
        }
        
        feedback.status = status;
        if (responseText && responseText.trim() !== '') {
            feedback.response = {
                text: responseText,
                respondedBy: req.session.name,
                respondedAt: new Date()
            };
        }
        feedback.updatedAt = new Date();
        
        await feedback.save();
        
        const token = jwt.sign({
            userId: req.session.userId,
            name: req.session.name,
            role: req.session.role,
            iat: Math.floor(Date.now() / 1000),
            exp: Math.floor(Date.now() / 1000) + (24 * 60 * 60)
        }, SECRET);
        
        res.json({
            success: true,
            message: "Phản hồi đã được gửi thành công",
            token: token,
            data: {
                feedback: {
                    _id: feedback._id,
                    status: feedback.status,
                    response: feedback.response,
                    updatedAt: feedback.updatedAt
                }
            }
        });
        
    } catch (error) {
        console.error("Error responding to feedback:", error);
        res.status(500).json({
            success: false,
            error: "Lỗi khi gửi phản hồi"
        });
    }
});
// Dashboard quản lý hộ khẩu
async function renderAccountManagement(req, res, error = null, status = 200) {
    const [residents, apartments, accounts] = await Promise.all([
        NhanKhauCollection.find().populate('hoKhau').sort({ hoTen: 1 }).lean(),
        ApartmentCollection.find().sort({ number: 1 }).lean(),
        UserCollection.find({ username: { $exists: true } }).select('name username role').sort({ username: 1 }).lean()
    ]);
    const success = req.session.accountSuccess;
    delete req.session.accountSuccess;
    if (!req.session.accountCsrf) req.session.accountCsrf = crypto.randomBytes(32).toString('hex');
    return res.status(status).render('toquan-tai-khoan', { residents, apartments, accounts, error, success, csrfToken: req.session.accountCsrf });
}

app.get('/toquan/tai-khoan', ensureAuthenticated, ensureToQuan, async (req, res) => {
    try {
        await renderAccountManagement(req, res);
    } catch (error) {
        console.error('Error loading accounts:', error);
        res.status(500).send('Không thể tải danh sách tài khoản.');
    }
});

app.post('/toquan/tai-khoan', ensureAuthenticated, ensureToQuan, async (req, res) => {
    let createdUser;
    try {
        if (!req.session.accountCsrf || req.body.csrfToken !== req.session.accountCsrf) {
            return res.status(403).send('Yêu cầu không hợp lệ.');
        }
        const { role, password, nhanKhauId, apartmentId } = req.body;
        const username = typeof req.body.username === 'string' ? req.body.username.trim().toLowerCase() : '';
        let name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
        if (!['cudan', 'topho', 'ketoan'].includes(role) || !/^[a-z0-9._-]{3,50}$/.test(username) ||
            typeof password !== 'string' || password.length < 8 || Buffer.byteLength(password, 'utf8') > 72 ||
            ['totruong', 'topho', 'ketoan', 'cudan1'].includes(username)) {
            return await renderAccountManagement(req, res, 'Thông tin không hợp lệ: tên đăng nhập 3–50 ký tự và mật khẩu từ 8 ký tự (tối đa 72 byte); không dùng tên tài khoản demo.', 400);
        }
        let person, apartment;
        if (role === 'cudan') {
            if (!mongoose.isValidObjectId(nhanKhauId) || !mongoose.isValidObjectId(apartmentId)) {
                return await renderAccountManagement(req, res, 'Hãy chọn nhân khẩu và căn hộ hợp lệ.', 400);
            }
            [person, apartment] = await Promise.all([
                NhanKhauCollection.findById(nhanKhauId).populate('hoKhau'),
                ApartmentCollection.findById(apartmentId)
            ]);
            if (!person || !person.hoKhau || !apartment) {
                return await renderAccountManagement(req, res, 'Nhân khẩu, hộ khẩu hoặc căn hộ không tồn tại.', 400);
            }
            name = person.hoTen;
        } else if (!name) {
            return await renderAccountManagement(req, res, 'Hãy nhập họ tên người được cấp tài khoản.', 400);
        }
        const data = { username, name, password: await bcrypt.hash(password, 10), role: role === 'ketoan' ? 'admin' : role, position: role === 'ketoan' ? 'Kế toán' : role === 'topho' ? 'Tổ phó' : 'Cư dân' };
        if (person) data.nhanKhau = person._id;
        createdUser = await UserCollection.create(data);
        if (person) {
            await ResidentCollection.create({ user: createdUser._id, apartment: apartment._id, fullName: person.hoTen, gender: person.gioiTinh, birthdate: person.ngaySinh, idNumber: person.cccd });
        }
        req.session.accountSuccess = 'Đã cấp tài khoản thành công.';
        return res.redirect('/toquan/tai-khoan');
    } catch (error) {
        if (createdUser) await UserCollection.deleteOne({ _id: createdUser._id });
        if (error.code === 11000) return await renderAccountManagement(req, res, 'Tên đăng nhập hoặc nhân khẩu đã được cấp tài khoản.', 400);
        console.error('Error creating account:', error);
        return res.status(500).send('Không thể cấp tài khoản.');
    }
});

app.post('/toquan/tai-khoan/:id/edit', ensureAuthenticated, ensureToQuan, async (req, res) => {
    try {
        if (!req.session.accountCsrf || req.body.csrfToken !== req.session.accountCsrf) return res.status(403).send('Yêu cầu không hợp lệ.');
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).send('Không tìm thấy tài khoản.');
        const account = await UserCollection.findOne({ _id: req.params.id, username: { $exists: true } });
        if (!account) return res.status(404).send('Không tìm thấy tài khoản.');
        const { role, password } = req.body;
        const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
        if (!name || !['cudan', 'topho', 'ketoan'].includes(role) ||
            (account.role === 'cudan') !== (role === 'cudan') ||
            (password && (typeof password !== 'string' || password.length < 8 || Buffer.byteLength(password, 'utf8') > 72))) {
            return await renderAccountManagement(req, res, 'Thông tin không hợp lệ hoặc không thể chuyển đổi vai trò cư dân.', 400);
        }
        if (account.role === 'cudan' && name !== account.name) {
            return await renderAccountManagement(req, res, 'Tên cư dân được lấy từ hồ sơ nhân khẩu và không thể sửa tại đây.', 400);
        }
        account.name = name;
        account.role = role === 'ketoan' ? 'admin' : role;
        account.position = role === 'ketoan' ? 'Kế toán' : role === 'topho' ? 'Tổ phó' : 'Cư dân';
        if (password) account.password = await bcrypt.hash(password, 10);
        await account.save();
        req.session.accountSuccess = 'Đã cập nhật tài khoản.';
        return res.redirect('/toquan/tai-khoan');
    } catch (error) {
        console.error('Error updating account:', error);
        return res.status(500).send('Không thể cập nhật tài khoản.');
    }
});

app.post('/toquan/tai-khoan/:id/delete', ensureAuthenticated, ensureToQuan, async (req, res) => {
    try {
        if (!req.session.accountCsrf || req.body.csrfToken !== req.session.accountCsrf) return res.status(403).send('Yêu cầu không hợp lệ.');
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).send('Không tìm thấy tài khoản.');
        const account = await UserCollection.findOne({ _id: req.params.id, username: { $exists: true } });
        if (!account) return res.status(404).send('Không tìm thấy tài khoản.');
        const resident = await ResidentCollection.findOne({ user: account._id });
        const referencedUser = await Promise.all([
            NoticeCollection.exists({ postedBy: account._id }),
            KhoanThuCollection.exists({ createdBy: account._id }),
            mongoose.model('maintenanceRequests').exists({ $or: [{ requestedBy: account._id }, { assignedTo: account._id }, { 'notes.addedBy': account._id }] })
        ]);
        if (referencedUser.some(Boolean) || (resident && (await NopTienCollection.exists({ residentId: resident._id }) || await FeedbackCollection.exists({ residentId: resident._id }) || await PaymentCollection.exists({ resident: resident._id })))) {
            return await renderAccountManagement(req, res, 'Không thể xóa tài khoản đã liên quan đến dữ liệu nghiệp vụ; dữ liệu lịch sử cần được giữ lại.', 400);
        }
        if (resident) await resident.deleteOne();
        await account.deleteOne();
        req.session.accountSuccess = 'Đã xóa tài khoản.';
        return res.redirect('/toquan/tai-khoan');
    } catch (error) {
        console.error('Error deleting account:', error);
        return res.status(500).send('Không thể xóa tài khoản.');
    }
});

app.get("/toquan/dashboard", ensureAuthenticated, ensureToQuan, async (req, res) => {
    try {
        // Lấy số liệu thống kê từ database
        const totalHoKhau = await HoKhauCollection.countDocuments();
        const totalNhanKhau = await NhanKhauCollection.countDocuments();
        const totalTamTru = await TamTruCollection.countDocuments();
        const totalTamVang = await TamVangCollection.countDocuments();
        
        // Thống kê giới tính
        const maleCount = await NhanKhauCollection.countDocuments({ gioiTinh: 'Nam' });
        const femaleCount = await NhanKhauCollection.countDocuments({ gioiTinh: 'Nữ' });
        
        // Lấy dữ liệu biến đổi nhân khẩu gần đây
        const recentChanges = await BienDoiNhanKhauCollection.find()
            .sort({ ngayThayDoi: -1 })
            .limit(5)
            .populate('nhanKhau')
            .populate('hoKhau');
        
        res.render("toquan-dashboard", {
            totalHoKhau,
            totalNhanKhau,
            totalTamTru,
            totalTamVang,
            maleCount,
            femaleCount,
            recentChanges
        });
    } catch (error) {
        console.error("Dashboard error:", error);
        res.status(500).send("Error loading dashboard: " + error.message);
    }
});

// Danh sách hộ khẩu
app.get("/toquan/hokhau", ensureAuthenticated, ensureToQuan, async (req, res) => {
    // Redirect to the main household management page
    res.redirect("/toquan/hokhau-nhankhau");
});

// Thêm hộ khẩu mới
app.get("/toquan/hokhau/add", ensureAuthenticated, ensureToQuan, (req, res) => {
    res.render("add-hokhau");
});

app.post("/toquan/hokhau/add", ensureAuthenticated, ensureToQuan, async (req, res) => {
    try {
        const { soHoKhau, hoTenChuHo, diaChi, ngayLamHoKhau, khuVuc, ghiChu, ngaySinhChuHo, gioiTinhChuHo } = req.body;
        const ngaySinh = new Date(ngaySinhChuHo);
        if (!soHoKhau || !hoTenChuHo || !diaChi || !ngaySinhChuHo || isNaN(ngaySinh.getTime()) || !['Nam', 'Nữ'].includes(gioiTinhChuHo)) {
            return res.status(400).render("add-hokhau", { error: "Vui lòng điền đầy đủ thông tin bắt buộc", formData: req.body });
        }

        // Kiểm tra sổ hộ khẩu đã tồn tại chưa
        const existingHoKhau = await HoKhauCollection.findOne({ soHoKhau });
        if (existingHoKhau) {
            return res.render("add-hokhau", { 
                error: "Số hộ khẩu đã tồn tại",
                formData: req.body
            });
        }
        
        // Xử lý ngày nếu nhập vào định dạng dd/mm/yyyy
        let parsedDate = new Date();
        if (ngayLamHoKhau) {
            if (ngayLamHoKhau.includes('/')) {
                const [day, month, year] = ngayLamHoKhau.split('/');
                parsedDate = new Date(year, month - 1, day);
            } else {
                const dateAttempt = new Date(ngayLamHoKhau);
                if (!isNaN(dateAttempt.getTime())) {
                    parsedDate = dateAttempt;
                }
            }
        }
        
        // Tạo hộ khẩu mới
        const newHoKhau = new HoKhauCollection({
            soHoKhau,
            hoTenChuHo,
            diaChi,
            ngayLamHoKhau: parsedDate,
            ghiChu: ghiChu || ""
        });
        
        const chuHo = new NhanKhauCollection({
            hoTen: hoTenChuHo,
            ngaySinh,
            gioiTinh: gioiTinhChuHo,
            hoKhau: newHoKhau._id,
            quanHeVoiChuHo: 'Chủ hộ',
            ngayDangKyThuongTru: parsedDate
        });
        await chuHo.validate();
        await newHoKhau.save();
        try {
            await chuHo.save();
        } catch (error) {
            await HoKhauCollection.deleteOne({ _id: newHoKhau._id });
            throw error;
        }

        // Ghi lại biến đổi nhân khẩu
        const bienDoi = new BienDoiNhanKhauCollection({
            hoKhau: newHoKhau._id,
            loaiThayDoi: 'Thêm mới',
            noiDung: `Thêm mới hộ khẩu số ${soHoKhau}`,
            nguoiThucHien: req.session.name
        });
        await bienDoi.save();
        
        res.redirect("/toquan/hokhau");
    } catch (error) {
        console.error("Error adding household:", error);
        res.render("add-hokhau", { 
            error: "Lỗi khi thêm hộ khẩu: " + error.message,
            formData: req.body
        });
    }
});

// Chi tiết hộ khẩu
app.get("/toquan/hokhau/:id", ensureAuthenticated, ensureToQuan, async (req, res) => {
    try {
        const hokhau = await HoKhauCollection.findById(req.params.id);
        if (!hokhau) {
            return res.status(404).send("Hộ khẩu không tồn tại");
        }
        
        // Redirect về trang quản lý hộ khẩu thay vì render view riêng
        // Người dùng có thể click vào hàng hộ khẩu để xem chi tiết các thành viên
        res.redirect("/toquan/hokhau-nhankhau");
    } catch (error) {
        console.error("Error viewing household:", error);
        res.status(500).send("Error viewing household: " + error.message);
    }
});


// Danh sách nhân khẩu
app.get("/toquan/nhankhau", ensureAuthenticated, ensureToQuan, async (req, res) => {
    // Redirect to the main household management page
    res.redirect("/toquan/hokhau-nhankhau");
});

// Thêm nhân khẩu mới
app.get("/toquan/nhankhau/add", ensureAuthenticated, ensureToQuan, async (req, res) => {
    try {
        // Lấy danh sách hộ khẩu cho dropdown
        const hokhauList = await HoKhauCollection.find().sort({ soHoKhau: 1 });
        res.render("add-nhankhau", { hokhauList });
    } catch (error) {
        console.error("Error loading add form:", error);
        res.status(500).send("Error loading form: " + error.message);
    }
});

app.post("/toquan/nhankhau/add", ensureAuthenticated, ensureToQuan, async (req, res) => {
    try {
        const { 
            hoTen, biDanh, ngaySinh, gioiTinh, noiSinh, nguyenQuan, 
            danToc, tonGiao, ngheNghiep, noiLamViec, cccd, ngayCap, 
            noiCap, hoKhau, quanHeVoiChuHo, diaChiTruoc, ghiChu 
        } = req.body;
        
        // Validate inputs
        if (!hoTen || !ngaySinh || !gioiTinh || !hoKhau) {
            const hokhauList = await HoKhauCollection.find().sort({ soHoKhau: 1 });
            return res.render("add-nhankhau", { 
                error: "Vui lòng nhập đầy đủ thông tin bắt buộc",
                formData: req.body,
                hokhauList
            });
        }
        
        // Parse dates
        let parsedNgaySinh = null;
        if (ngaySinh) {
            if (ngaySinh.includes('/')) {
                const [day, month, year] = ngaySinh.split('/');
                parsedNgaySinh = new Date(year, month - 1, day);
            } else {
                parsedNgaySinh = new Date(ngaySinh);
            }
        }
        
        let parsedNgayCap = null;
        if (ngayCap) {
            if (ngayCap.includes('/')) {
                const [day, month, year] = ngayCap.split('/');
                parsedNgayCap = new Date(year, month - 1, day);
            } else {
                parsedNgayCap = new Date(ngayCap);
            }
        }
        
        // Tạo nhân khẩu mới
        const newNhanKhau = new NhanKhauCollection({
            hoTen,
            biDanh: biDanh || "",
            ngaySinh: parsedNgaySinh,
            gioiTinh,
            noiSinh: noiSinh || "",
            nguyenQuan: nguyenQuan || "",
            danToc: danToc || "",
            tonGiao: tonGiao || "",
            ngheNghiep: ngheNghiep || "",
            noiLamViec: noiLamViec || "",
            cccd: cccd || "",
            ngayCap: parsedNgayCap,
            noiCap: noiCap || "",
            hoKhau,
            quanHeVoiChuHo: quanHeVoiChuHo || "",
            ngayDangKyThuongTru: new Date(),
            diaChiTruoc: diaChiTruoc || "",
            ghiChu: ghiChu || ""
        });
        
        await newNhanKhau.save();
        
        // Ghi lại biến đổi nhân khẩu
        const hokhauInfo = await HoKhauCollection.findById(hoKhau);
        const bienDoi = new BienDoiNhanKhauCollection({
            nhanKhau: newNhanKhau._id,
            hoKhau: hoKhau,
            loaiThayDoi: 'Thêm mới',
            noiDung: `Thêm mới nhân khẩu ${hoTen} vào hộ khẩu số ${hokhauInfo.soHoKhau}`,
            nguoiThucHien: req.session.name
        });
        await bienDoi.save();
        
        res.redirect("/toquan/nhankhau");
    } catch (error) {
        console.error("Error adding resident:", error);
        const hokhauList = await HoKhauCollection.find().sort({ soHoKhau: 1 });
        res.render("add-nhankhau", { 
            error: "Lỗi khi thêm nhân khẩu: " + error.message,
            formData: req.body,
            hokhauList
        });
    }
});

// Quản lý tạm trú, tạm vắng
app.get("/toquan/tamtrutamvang", ensureAuthenticated, ensureToQuan, async (req, res) => {
    try {
        const tamTruList = await TamTruCollection.find()
            .populate('nhanKhau')
            .sort({ tuNgay: -1 });
            
        const tamVangList = await TamVangCollection.find()
            .populate('nhanKhau')
            .sort({ tuNgay: -1 });
            
        res.render("tamtrutamvang", { tamTruList, tamVangList });
    } catch (error) {
        console.error("Error loading temporary residence data:", error);
        res.status(500).send("Error loading data: " + error.message);
    }
});

// Đăng ký tạm trú
app.get("/toquan/tamtru/add", ensureAuthenticated, ensureToQuan, async (req, res) => {
    try {
        const nhankhauList = await NhanKhauCollection.find().sort({ hoTen: 1 });
        res.render("add-tamtru", { nhankhauList });
    } catch (error) {
        console.error("Error loading form:", error);
        res.status(500).send("Error loading form: " + error.message);
    }
});

app.post("/toquan/tamtru/add", ensureAuthenticated, ensureToQuan, async (req, res) => {
    try {
        const { nhanKhau, diaChiTamTru, tuNgay, denNgay, lyDo } = req.body;
        
        // Validate inputs
        if (!nhanKhau || !diaChiTamTru || !tuNgay || !denNgay) {
            const nhankhauList = await NhanKhauCollection.find().sort({ hoTen: 1 });
            return res.render("add-tamtru", { 
                error: "Vui lòng nhập đầy đủ thông tin bắt buộc",
                formData: req.body,
                nhankhauList
            });
        }
        
        // Parse dates
        let parsedTuNgay = null;
        if (tuNgay) {
            if (tuNgay.includes('/')) {
                const [day, month, year] = tuNgay.split('/');
                parsedTuNgay = new Date(year, month - 1, day);
            } else {
                parsedTuNgay = new Date(tuNgay);
            }
        }
        
        let parsedDenNgay = null;
        if (denNgay) {
            if (denNgay.includes('/')) {
                const [day, month, year] = denNgay.split('/');
                parsedDenNgay = new Date(year, month - 1, day);
            } else {
                parsedDenNgay = new Date(denNgay);
            }
        }
        
        // Tạo đăng ký tạm trú mới
        const newTamTru = new TamTruCollection({
            nhanKhau,
            diaChiTamTru,
            tuNgay: parsedTuNgay,
            denNgay: parsedDenNgay,
            lyDo: lyDo || "",
            trangThai: 'Đã duyệt'
        });
        
        await newTamTru.save();
        
        // Ghi lại biến đổi nhân khẩu
        const nhankhauInfo = await NhanKhauCollection.findById(nhanKhau);
        const bienDoi = new BienDoiNhanKhauCollection({
            nhanKhau: nhanKhau,
            hoKhau: nhankhauInfo.hoKhau,
            loaiThayDoi: 'Tạm trú',
            noiDung: `Đăng ký tạm trú cho ${nhankhauInfo.hoTen} từ ${tuNgay} đến ${denNgay}`,
            nguoiThucHien: req.session.name
        });
        await bienDoi.save();
        
        res.redirect("/toquan/tamtrutamvang");
    } catch (error) {
        console.error("Error adding temporary residence:", error);
        const nhankhauList = await NhanKhauCollection.find().sort({ hoTen: 1 });
        res.render("add-tamtru", { 
            error: "Lỗi khi thêm tạm trú: " + error.message,
            formData: req.body,
            nhankhauList
        });
    }
});

// Thống kê dân cư
app.get("/toquan/thongke", ensureAuthenticated, ensureToQuan, async (req, res) => {
    try {
        // Thống kê tổng số
        const totalHoKhau = await HoKhauCollection.countDocuments();
        const totalNhanKhau = await NhanKhauCollection.countDocuments();
        const totalTamTru = await TamTruCollection.countDocuments({ trangThai: 'Đã duyệt' });
        const totalTamVang = await TamVangCollection.countDocuments({ trangThai: 'Đã duyệt' });
        
        // Thống kê giới tính
        const maleCount = await NhanKhauCollection.countDocuments({ gioiTinh: 'Nam' });
        const femaleCount = await NhanKhauCollection.countDocuments({ gioiTinh: 'Nữ' });
        
        // Thống kê theo độ tuổi
        const currentYear = new Date().getFullYear();
        
        // Dưới 18 tuổi
        const under18Count = await NhanKhauCollection.countDocuments({
            ngaySinh: { $gt: new Date(`${currentYear-18}-01-01`) }
        });
        
        // Từ 18 đến 60 tuổi
        const adult18to60Count = await NhanKhauCollection.countDocuments({
            ngaySinh: { 
                $lte: new Date(`${currentYear-18}-01-01`),
                $gt: new Date(`${currentYear-60}-01-01`)
            }
        });
        
        // Trên 60 tuổi
        const over60Count = await NhanKhauCollection.countDocuments({
            ngaySinh: { $lte: new Date(`${currentYear-60}-01-01`) }
        });
        
        // Biến động nhân khẩu theo tháng
        const monthLabels = [];
        const populationChanges = [];
        
        // Tính toán cho 6 tháng gần nhất
        for (let i = 5; i >= 0; i--) {
            const date = new Date();
            date.setMonth(date.getMonth() - i);
            
            const monthYear = `${date.getMonth()+1}/${date.getFullYear()}`;
            monthLabels.push(monthYear);
            
            const startOfMonth = new Date(date.getFullYear(), date.getMonth(), 1);
            const endOfMonth = new Date(date.getFullYear(), date.getMonth() + 1, 0);
            
            const changes = await BienDoiNhanKhauCollection.countDocuments({
                ngayThayDoi: {
                    $gte: startOfMonth,
                    $lte: endOfMonth
                }
            });
            
            populationChanges.push(changes);
        }
        
        res.render("thongke-dancu", {
            totalHoKhau,
            totalNhanKhau,
            totalTamTru,
            totalTamVang,
            maleCount,
            femaleCount,
            under18Count,
            adult18to60Count,
            over60Count,
            monthLabels,
            populationChanges
        });
    } catch (error) {
        console.error("Error generating statistics:", error);
        res.status(500).send("Error generating statistics: " + error.message);
    }
});

// Truy vấn và tìm kiếm
app.get("/toquan/truyvan", ensureAuthenticated, ensureToQuan, async (req, res) => {
    try {
        // Lấy tất cả các tham số tìm kiếm
        const { hoTen, cccd, soHoKhau, diaChi } = req.query;
        
        let nhankhauResults = [];
        let hokhauResults = [];
        
        // Nếu có tham số tìm kiếm
        if (hoTen || cccd || soHoKhau || diaChi) {
            let nhankhauQuery = {};
            let hokhauQuery = {};
            
            // Xây dựng query nhân khẩu
            if (hoTen) {
                nhankhauQuery.hoTen = { $regex: hoTen, $options: 'i' };
            }
            
            if (cccd) {
                nhankhauQuery.cccd = { $regex: cccd, $options: 'i' };
            }
            
            // Xây dựng query hộ khẩu
            if (soHoKhau) {
                hokhauQuery.soHoKhau = { $regex: soHoKhau, $options: 'i' };
            }
            
            if (diaChi) {
                hokhauQuery.diaChi = { $regex: diaChi, $options: 'i' };
            }
            
            // Thực hiện tìm kiếm
            if (Object.keys(nhankhauQuery).length > 0) {
                nhankhauResults = await NhanKhauCollection.find(nhankhauQuery)
                    .populate('hoKhau')
                    .limit(50);
            }
            
            if (Object.keys(hokhauQuery).length > 0) {
                hokhauResults = await HoKhauCollection.find(hokhauQuery)
                    .limit(50);
                    
                // Nếu tìm thấy hộ khẩu, lấy thêm nhân khẩu trong các hộ đó
                if (hokhauResults.length > 0 && !hoTen && !cccd) {
                    const hokhauIds = hokhauResults.map(hk => hk._id);
                    const nhankhauInHokhau = await NhanKhauCollection.find({
                        hoKhau: { $in: hokhauIds }
                    }).populate('hoKhau');
                    
                    // Thêm vào kết quả nhân khẩu nếu chưa có
                    for (const nk of nhankhauInHokhau) {
                        if (!nhankhauResults.some(item => item._id.toString() === nk._id.toString())) {
                            nhankhauResults.push(nk);
                        }
                    }
                }
            }
        }
        
        res.render("truyvan", {
            nhankhauResults,
            hokhauResults,
            query: req.query
        });
    } catch (error) {
        console.error("Error searching:", error);
        res.status(500).send("Error searching: " + error.message);
    }
});

// Biến đổi nhân khẩu
app.get("/toquan/biendoi", ensureAuthenticated, ensureToQuan, async (req, res) => {
    try {
        // Tìm kiếm theo khoảng thời gian
        const { from, to, type } = req.query;
        
        let query = {};
        
        // Lọc theo loại thay đổi
        if (type && type !== 'all') {
            query.loaiThayDoi = type;
        }
        
        // Lọc theo khoảng thời gian
        if (from || to) {
            query.ngayThayDoi = {};
            
            if (from) {
                let fromDate;
                if (from.includes('/')) {
                    const [day, month, year] = from.split('/');
                    fromDate = new Date(year, month - 1, day);
                } else {
                    fromDate = new Date(from);
                }
                query.ngayThayDoi.$gte = fromDate;
            }
            
            if (to) {
                let toDate;
                if (to.includes('/')) {
                    const [day, month, year] = to.split('/');
                    toDate = new Date(year, month - 1, day);
                    // Đặt giờ là cuối ngày
                    toDate.setHours(23, 59, 59, 999);
                } else {
                    toDate = new Date(to);
                    toDate.setHours(23, 59, 59, 999);
                }
                query.ngayThayDoi.$lte = toDate;
            }
        }
        
        // Lấy danh sách biến đổi nhân khẩu
        const bienDoiList = await BienDoiNhanKhauCollection.find(query)
            .populate('nhanKhau')
            .populate('hoKhau')
            .sort({ ngayThayDoi: -1 });
        
        res.render("biendoi-nhankhau", {
            bienDoiList,
            query: req.query
        });
    } catch (error) {
        console.error("Error loading population changes:", error);
        res.status(500).send("Error loading population changes: " + error.message);
    }
});
app.get("/toquan/hokhau-nhankhau", ensureAuthenticated, ensureToQuan, async (req, res) => {
    try {
        // Lấy danh sách hộ khẩu để hiển thị
        const hokhauList = await HoKhauCollection.find().sort({ soHoKhau: 1 });
        
        // Count members for each household
        const hokhauWithMembers = [];
        
        for (const hokhau of hokhauList) {
            // Count residents in this household
            const memberCount = await NhanKhauCollection.countDocuments({ hoKhau: hokhau._id });
            
            // Get list of residents in this household
            const members = await NhanKhauCollection.find({ hoKhau: hokhau._id }).sort({ quanHeVoiChuHo: 1 });
            
            // Add both to the household object
            hokhauWithMembers.push({
                ...hokhau.toObject(),
                memberCount,
                members
            });
        }
        
        // Lấy tất cả nhân khẩu với thông tin hộ khẩu
        const nhankhauList = await NhanKhauCollection.find()
            .populate('hoKhau')
            .sort({ hoTen: 1 });
        
        // Lấy dữ liệu tạm trú tạm vắng
        const tamTruList = await TamTruCollection.find()
            .populate('nhanKhau')
            .sort({ tuNgay: -1 });
            
        const tamVangList = await TamVangCollection.find()
            .populate('nhanKhau')
            .sort({ tuNgay: -1 });
        
        res.render("hokhau-nhankhau", {
            totalHoKhau: hokhauList.length,
            totalNhanKhau: nhankhauList.length,
            hokhauList: hokhauWithMembers,
            nhankhauList,
            tamTruList,
            tamVangList
        });
    } catch (error) {
        console.error("Error loading household management:", error);
        res.status(500).send("Error loading page: " + error.message);
    }
});
// Route trang thêm hộ khẩu
app.get("/toquan/hokhau/add", ensureAuthenticated, ensureToQuan, (req, res) => {
    res.render("add-hokhau");
});

// Route xử lý thêm hộ khẩu
app.post("/toquan/hokhau/add", ensureAuthenticated, ensureToQuan, async (req, res) => {
    try {
        const { soHoKhau, hoTenChuHo, diaChi, ngayLamHoKhau, khuVuc, ghiChu } = req.body;
        
        // Validate inputs
        if (!soHoKhau || !hoTenChuHo || !diaChi) {
            return res.render("add-hokhau", { 
                error: "Vui lòng điền đầy đủ thông tin bắt buộc",
                formData: req.body
            });
        }
        
        // Kiểm tra số hộ khẩu đã tồn tại chưa
        const existingHoKhau = await HoKhauCollection.findOne({ soHoKhau });
        if (existingHoKhau) {
            return res.render("add-hokhau", { 
                error: "Số hộ khẩu đã tồn tại",
                formData: req.body
            });
        }
        
        // Xử lý ngày nếu nhập vào định dạng dd/mm/yyyy
        let parsedDate = new Date();
        if (ngayLamHoKhau) {
            if (ngayLamHoKhau.includes('/')) {
                const [day, month, year] = ngayLamHoKhau.split('/');
                parsedDate = new Date(year, month - 1, day);
            } else {
                const dateAttempt = new Date(ngayLamHoKhau);
                if (!isNaN(dateAttempt.getTime())) {
                    parsedDate = dateAttempt;
                }
            }
        }
        
        // Tạo hộ khẩu mới
        const newHoKhau = new HoKhauCollection({
            soHoKhau,
            hoTenChuHo,
            diaChi,
            ngayLamHoKhau: parsedDate,
            ghiChu: ghiChu || ""
        });
        
        await newHoKhau.save();
        
        // Ghi lại biến đổi nhân khẩu
        const bienDoi = new BienDoiNhanKhauCollection({
            hoKhau: newHoKhau._id,
            loaiThayDoi: 'Thêm mới',
            ngayThayDoi: new Date(),
            noiDung: `Thêm mới hộ khẩu số ${soHoKhau}`,
            nguoiThucHien: req.session.name
        });
        await bienDoi.save();
        
        // Redirect to the newly created household
        res.redirect("/toquan/hokhau-nhankhau");
    } catch (error) {
        console.error("Error adding household:", error);
        res.render("add-hokhau", { 
            error: "Lỗi khi thêm hộ khẩu: " + error.message,
            formData: req.body
        });
    }
});

// Route trang thêm nhân khẩu
app.get("/toquan/nhankhau/add", ensureAuthenticated, ensureToQuan, async (req, res) => {
    try {
        // Lấy danh sách hộ khẩu cho dropdown
        const hokhauList = await HoKhauCollection.find().sort({ soHoKhau: 1 });
        res.render("add-nhankhau", { hokhauList });
    } catch (error) {
        console.error("Error loading add form:", error);
        res.status(500).send("Error loading form: " + error.message);
    }
});

// Route xử lý thêm nhân khẩu
app.post("/toquan/nhankhau/add", ensureAuthenticated, ensureToQuan, async (req, res) => {
    try {
        const { 
            hoTen, biDanh, ngaySinh, gioiTinh, noiSinh, nguyenQuan, 
            danToc, tonGiao, ngheNghiep, noiLamViec, cccd, ngayCap, 
            noiCap, hoKhau, quanHeVoiChuHo, ngayDangKyThuongTru, diaChiTruoc, ghiChu 
        } = req.body;
        
        // Lấy danh sách hộ khẩu cho form (trong trường hợp xảy ra lỗi)
        const hokhauList = await HoKhauCollection.find().sort({ soHoKhau: 1 });
        
        // Validate inputs
        if (!hoTen || !ngaySinh || !gioiTinh || !hoKhau || !quanHeVoiChuHo) {
            return res.render("add-nhankhau", { 
                error: "Vui lòng nhập đầy đủ thông tin bắt buộc",
                formData: req.body,
                hokhauList
            });
        }
        
        // Xử lý ngày sinh, ngày cấp, ngày đăng ký thường trú
        let parsedNgaySinh = null;
        if (ngaySinh) {
            if (ngaySinh.includes('/')) {
                const [day, month, year] = ngaySinh.split('/');
                parsedNgaySinh = new Date(year, month - 1, day);
            } else {
                parsedNgaySinh = new Date(ngaySinh);
            }
        }
        
        let parsedNgayCap = null;
        if (ngayCap) {
            if (ngayCap.includes('/')) {
                const [day, month, year] = ngayCap.split('/');
                parsedNgayCap = new Date(year, month - 1, day);
            } else {
                parsedNgayCap = new Date(ngayCap);
            }
        }
        
        let parsedNgayDangKyThuongTru = new Date();
        if (ngayDangKyThuongTru) {
            if (ngayDangKyThuongTru.includes('/')) {
                const [day, month, year] = ngayDangKyThuongTru.split('/');
                parsedNgayDangKyThuongTru = new Date(year, month - 1, day);
            } else {
                const dateAttempt = new Date(ngayDangKyThuongTru);
                if (!isNaN(dateAttempt.getTime())) {
                    parsedNgayDangKyThuongTru = dateAttempt;
                }
            }
        }
        
        // Tạo nhân khẩu mới
        const newNhanKhau = new NhanKhauCollection({
            hoTen,
            biDanh: biDanh || "",
            ngaySinh: parsedNgaySinh,
            gioiTinh,
            noiSinh: noiSinh || "",
            nguyenQuan: nguyenQuan || "",
            danToc: danToc || "Kinh",
            tonGiao: tonGiao || "Không",
            ngheNghiep: ngheNghiep || "",
            noiLamViec: noiLamViec || "",
            cccd: cccd || "",
            ngayCap: parsedNgayCap,
            noiCap: noiCap || "",
            hoKhau,
            quanHeVoiChuHo,
            ngayDangKyThuongTru: parsedNgayDangKyThuongTru,
            diaChiTruoc: diaChiTruoc || "",
            ghiChu: ghiChu || ""
        });
        
        await newNhanKhau.save();
        
        // Lấy thông tin hộ khẩu
        const hokhauInfo = await HoKhauCollection.findById(hoKhau);
        
        // Ghi lại biến đổi nhân khẩu
        const bienDoi = new BienDoiNhanKhauCollection({
            nhanKhau: newNhanKhau._id,
            hoKhau: hoKhau,
            loaiThayDoi: 'Thêm mới',
            ngayThayDoi: new Date(),
            noiDung: `Thêm mới nhân khẩu ${hoTen} vào hộ khẩu số ${hokhauInfo.soHoKhau}`,
            nguoiThucHien: req.session.name
        });
        await bienDoi.save();
        
        res.redirect("/toquan/hokhau-nhankhau");
    } catch (error) {
        console.error("Error adding resident:", error);
        const hokhauList = await HoKhauCollection.find().sort({ soHoKhau: 1 });
        res.render("add-nhankhau", { 
            error: "Lỗi khi thêm nhân khẩu: " + error.message,
            formData: req.body,
            hokhauList
        });
    }
});
app.get("/toquan/nhankhau/:id", ensureAuthenticated, ensureToQuan, async (req, res) => {
    try {
        const nhankhau = await NhanKhauCollection.findById(req.params.id).populate('hoKhau');
        
        if (!nhankhau) {
            return res.status(404).send("Nhân khẩu không tồn tại");
        }
        
        // Redirect về trang quản lý hộ khẩu, tab nhân khẩu
        res.redirect("/toquan/hokhau-nhankhau");
    } catch (error) {
        console.error("Error viewing resident:", error);
        res.status(500).send("Error viewing resident: " + error.message);
    }
});

// Chỉnh sửa nhân khẩu - GET
app.get("/toquan/nhankhau/:id/edit", ensureAuthenticated, ensureToQuan, async (req, res) => {
    try {
        const nhankhau = await NhanKhauCollection.findById(req.params.id);
        const hokhauList = await HoKhauCollection.find().sort({ soHoKhau: 1 });
        
        if (!nhankhau) {
            return res.status(404).send("Nhân khẩu không tồn tại");
        }
        
        // Format dates
        const formData = {
            ...nhankhau.toObject(),
            ngaySinh: nhankhau.ngaySinh ? 
                `${nhankhau.ngaySinh.getDate()}/${nhankhau.ngaySinh.getMonth() + 1}/${nhankhau.ngaySinh.getFullYear()}` : '',
            ngayCap: nhankhau.ngayCap ? 
                `${nhankhau.ngayCap.getDate()}/${nhankhau.ngayCap.getMonth() + 1}/${nhankhau.ngayCap.getFullYear()}` : '',
            ngayDangKyThuongTru: nhankhau.ngayDangKyThuongTru ? 
                `${nhankhau.ngayDangKyThuongTru.getDate()}/${nhankhau.ngayDangKyThuongTru.getMonth() + 1}/${nhankhau.ngayDangKyThuongTru.getFullYear()}` : '',
            hoKhau: nhankhau.hoKhau.toString()
        };
        
        res.render("add-nhankhau", { 
            formData,
            hokhauList,
            isEditing: true 
        });
    } catch (error) {
        console.error("Error loading edit form:", error);
        res.status(500).send("Error loading edit form: " + error.message);
    }
});

// Chỉnh sửa nhân khẩu - POST
app.post("/toquan/nhankhau/:id/edit", ensureAuthenticated, ensureToQuan, async (req, res) => {
    try {
        const { 
            hoTen, biDanh, ngaySinh, gioiTinh, noiSinh, nguyenQuan, 
            danToc, tonGiao, ngheNghiep, noiLamViec, cccd, ngayCap, 
            noiCap, hoKhau, quanHeVoiChuHo, ngayDangKyThuongTru, diaChiTruoc, ghiChu 
        } = req.body;
        
        const nhanKhauId = req.params.id;
        const hokhauList = await HoKhauCollection.find().sort({ soHoKhau: 1 });
        
        // Validate inputs
        if (!hoTen || !ngaySinh || !gioiTinh || !hoKhau || !quanHeVoiChuHo) {
            return res.render("add-nhankhau", { 
                error: "Vui lòng nhập đầy đủ thông tin bắt buộc",
                formData: req.body,
                hokhauList,
                isEditing: true
            });
        }
        
        // Parse dates
        let parsedNgaySinh = null;
        if (ngaySinh) {
            if (ngaySinh.includes('/')) {
                const [day, month, year] = ngaySinh.split('/');
                parsedNgaySinh = new Date(year, month - 1, day);
            } else {
                parsedNgaySinh = new Date(ngaySinh);
            }
        }
        
        let parsedNgayCap = null;
        if (ngayCap) {
            if (ngayCap.includes('/')) {
                const [day, month, year] = ngayCap.split('/');
                parsedNgayCap = new Date(year, month - 1, day);
            } else {
                parsedNgayCap = new Date(ngayCap);
            }
        }
        
        let parsedNgayDangKyThuongTru = new Date();
        if (ngayDangKyThuongTru) {
            if (ngayDangKyThuongTru.includes('/')) {
                const [day, month, year] = ngayDangKyThuongTru.split('/');
                parsedNgayDangKyThuongTru = new Date(year, month - 1, day);
            } else {
                const dateAttempt = new Date(ngayDangKyThuongTru);
                if (!isNaN(dateAttempt.getTime())) {
                    parsedNgayDangKyThuongTru = dateAttempt;
                }
            }
        }
        
        // Cập nhật nhân khẩu
        const updatedNhanKhau = await NhanKhauCollection.findByIdAndUpdate(
            nhanKhauId,
            {
                hoTen,
                biDanh: biDanh || "",
                ngaySinh: parsedNgaySinh,
                gioiTinh,
                noiSinh: noiSinh || "",
                nguyenQuan: nguyenQuan || "",
                danToc: danToc || "Kinh",
                tonGiao: tonGiao || "Không",
                ngheNghiep: ngheNghiep || "",
                noiLamViec: noiLamViec || "",
                cccd: cccd || "",
                ngayCap: parsedNgayCap,
                noiCap: noiCap || "",
                hoKhau,
                quanHeVoiChuHo,
                ngayDangKyThuongTru: parsedNgayDangKyThuongTru,
                diaChiTruoc: diaChiTruoc || "",
                ghiChu: ghiChu || ""
            },
            { new: true }
        );
        
        if (!updatedNhanKhau) {
            return res.status(404).send("Nhân khẩu không tồn tại");
        }
        
        // Lấy thông tin hộ khẩu
        const hokhauInfo = await HoKhauCollection.findById(hoKhau);
        
        // Ghi lại biến đổi nhân khẩu
        const bienDoi = new BienDoiNhanKhauCollection({
            nhanKhau: nhanKhauId,
            hoKhau: hoKhau,
            loaiThayDoi: 'Chỉnh sửa',
            ngayThayDoi: new Date(),
            noiDung: `Chỉnh sửa thông tin nhân khẩu ${hoTen}`,
            nguoiThucHien: req.session.name
        });
        await bienDoi.save();
        
        res.redirect("/toquan/hokhau-nhankhau");
    } catch (error) {
        console.error("Error updating resident:", error);
        const hokhauList = await HoKhauCollection.find().sort({ soHoKhau: 1 });
        res.render("add-nhankhau", { 
            error: "Lỗi khi cập nhật nhân khẩu: " + error.message,
            formData: req.body,
            hokhauList,
            isEditing: true
        });
    }
});

// Xóa nhân khẩu
app.get("/toquan/nhankhau/:id/delete", ensureAuthenticated, ensureToQuan, async (req, res) => {
    try {
        const nhanKhauId = req.params.id;
        
        // Kiểm tra xem nhân khẩu có tồn tại không
        const nhanKhau = await NhanKhauCollection.findById(nhanKhauId).populate('hoKhau');
        if (!nhanKhau) {
            return res.status(404).send("Nhân khẩu không tồn tại");
        }
        
        // Ghi lại biến đổi nhân khẩu trước khi xóa
        const bienDoi = new BienDoiNhanKhauCollection({
            nhanKhau: nhanKhauId,
            hoKhau: nhanKhau.hoKhau._id,
            loaiThayDoi: 'Xóa',
            ngayThayDoi: new Date(),
            noiDung: `Xóa nhân khẩu ${nhanKhau.hoTen} khỏi hộ khẩu số ${nhanKhau.hoKhau.soHoKhau}`,
            nguoiThucHien: req.session.name
        });
        await bienDoi.save();
        
        // Xóa nhân khẩu
        await NhanKhauCollection.findByIdAndDelete(nhanKhauId);
        
        // Redirect về trang quản lý hộ khẩu
        res.redirect("/toquan/hokhau-nhankhau");
    } catch (error) {
        console.error("Error deleting resident:", error);
        res.status(500).send("Error deleting resident: " + error.message);
    }
});
app.get("/toquan/hokhau/:id/delete", ensureAuthenticated, ensureToQuan, async (req, res) => {
    try {
        const hoKhauId = req.params.id;
        
        // Kiểm tra xem hộ khẩu có tồn tại không
        const hoKhau = await HoKhauCollection.findById(hoKhauId);
        if (!hoKhau) {
            return res.status(404).send("Hộ khẩu không tồn tại");
        }
        
        // Lấy danh sách nhân khẩu trong hộ khẩu để ghi log
        const nhankhauList = await NhanKhauCollection.find({ hoKhau: hoKhauId });
        
        // Ghi lại biến đổi cho từng nhân khẩu bị xóa
        for (const nhankhau of nhankhauList) {
            const bienDoi = new BienDoiNhanKhauCollection({
                nhanKhau: nhankhau._id,
                hoKhau: hoKhauId,
                loaiThayDoi: 'Xóa',
                ngayThayDoi: new Date(),
                noiDung: `Xóa nhân khẩu ${nhankhau.hoTen} do xóa hộ khẩu số ${hoKhau.soHoKhau}`,
                nguoiThucHien: req.session.name
            });
            await bienDoi.save();
        }
        
        // Xóa tất cả nhân khẩu trong hộ khẩu này trước
        await NhanKhauCollection.deleteMany({ hoKhau: hoKhauId });
        
        // Xóa các bản ghi tạm trú, tạm vắng liên quan đến các nhân khẩu trong hộ khẩu này
        const nhankhauIds = nhankhauList.map(nk => nk._id);
        if (nhankhauIds.length > 0) {
            await TamTruCollection.deleteMany({ nhanKhau: { $in: nhankhauIds } });
            await TamVangCollection.deleteMany({ nhanKhau: { $in: nhankhauIds } });
        }
        
        // Ghi lại biến đổi cho hộ khẩu
        const bienDoi = new BienDoiNhanKhauCollection({
            hoKhau: hoKhauId,
            loaiThayDoi: 'Xóa',
            ngayThayDoi: new Date(),
            noiDung: `Xóa hộ khẩu số ${hoKhau.soHoKhau} và ${nhankhauList.length} nhân khẩu`,
            nguoiThucHien: req.session.name
        });
        await bienDoi.save();
        
        // Xóa hộ khẩu
        await HoKhauCollection.findByIdAndDelete(hoKhauId);
        
        console.log(`Đã xóa hộ khẩu ${hoKhau.soHoKhau} và ${nhankhauList.length} nhân khẩu`);
        
        // Redirect về trang quản lý hộ khẩu
        res.redirect("/toquan/hokhau-nhankhau");
    } catch (error) {
        console.error("Error deleting household:", error);
        res.status(500).send("Error deleting household: " + error.message);
    }
});

// Chỉnh sửa hộ khẩu - GET
app.get("/toquan/hokhau/:id/edit", ensureAuthenticated, ensureToQuan, async (req, res) => {
    try {
        const hoKhau = await HoKhauCollection.findById(req.params.id);
        
        if (!hoKhau) {
            return res.status(404).send("Hộ khẩu không tồn tại");
        }
        
        // Format ngày để hiển thị trong form
        const formData = {
            ...hoKhau.toObject(),
            ngayLamHoKhau: hoKhau.ngayLamHoKhau ? 
                `${hoKhau.ngayLamHoKhau.getDate()}/${hoKhau.ngayLamHoKhau.getMonth() + 1}/${hoKhau.ngayLamHoKhau.getFullYear()}` : ''
        };
        
        res.render("add-hokhau", { 
            formData,
            isEditing: true 
        });
    } catch (error) {
        console.error("Error loading edit form:", error);
        res.status(500).send("Error loading edit form: " + error.message);
    }
});

// Chỉnh sửa hộ khẩu - POST
app.post("/toquan/hokhau/:id/edit", ensureAuthenticated, ensureToQuan, async (req, res) => {
    try {
        const { soHoKhau, hoTenChuHo, diaChi, ngayLamHoKhau, khuVuc, ghiChu } = req.body;
        const hoKhauId = req.params.id;
        
        // Validate inputs
        if (!soHoKhau || !hoTenChuHo || !diaChi) {
            return res.render("add-hokhau", { 
                error: "Vui lòng điền đầy đủ thông tin bắt buộc",
                formData: req.body,
                isEditing: true
            });
        }
        
        // Kiểm tra số hộ khẩu đã tồn tại chưa (trừ chính nó)
        const existingHoKhau = await HoKhauCollection.findOne({ 
            soHoKhau,
            _id: { $ne: hoKhauId }
        });
        if (existingHoKhau) {
            return res.render("add-hokhau", { 
                error: "Số hộ khẩu đã tồn tại",
                formData: req.body,
                isEditing: true
            });
        }
        
        // Xử lý ngày
        let parsedDate = new Date();
        if (ngayLamHoKhau) {
            if (ngayLamHoKhau.includes('/')) {
                const [day, month, year] = ngayLamHoKhau.split('/');
                parsedDate = new Date(year, month - 1, day);
            } else {
                const dateAttempt = new Date(ngayLamHoKhau);
                if (!isNaN(dateAttempt.getTime())) {
                    parsedDate = dateAttempt;
                }
            }
        }
        
        // Cập nhật hộ khẩu
        const updatedHoKhau = await HoKhauCollection.findByIdAndUpdate(
            hoKhauId,
            {
                soHoKhau,
                hoTenChuHo,
                diaChi,
                ngayLamHoKhau: parsedDate,
                khuVuc: khuVuc || "",
                ghiChu: ghiChu || ""
            },
            { new: true }
        );
        
        if (!updatedHoKhau) {
            return res.status(404).send("Hộ khẩu không tồn tại");
        }
        
        // Ghi lại biến đổi
        const bienDoi = new BienDoiNhanKhauCollection({
            hoKhau: hoKhauId,
            loaiThayDoi: 'Chỉnh sửa',
            ngayThayDoi: new Date(),
            noiDung: `Chỉnh sửa thông tin hộ khẩu số ${soHoKhau}`,
            nguoiThucHien: req.session.name
        });
        await bienDoi.save();
        
        res.redirect("/toquan/hokhau-nhankhau");
    } catch (error) {
        console.error("Error updating household:", error);
        res.render("add-hokhau", { 
            error: "Lỗi khi cập nhật hộ khẩu: " + error.message,
            formData: req.body,
            isEditing: true
        });
    }
});

app.get("/toquan/tamtrutamvang", ensureAuthenticated, ensureToQuan, async (req, res) => {
    try {
        const tamTruList = await TamTruCollection.find()
            .populate('nhanKhau')
            .sort({ tuNgay: -1 });
            
        const tamVangList = await TamVangCollection.find()
            .populate('nhanKhau')
            .sort({ tuNgay: -1 });
            
        res.render("tamtrutamvang", { tamTruList, tamVangList });
    } catch (error) {
        console.error("Error loading temporary residence data:", error);
        res.status(500).send("Error loading data: " + error.message);
    }
});

// Thêm tạm trú mới
app.get("/toquan/tamtru/add", ensureAuthenticated, ensureToQuan, async (req, res) => {
    try {
        const nhankhauList = await NhanKhauCollection.find().sort({ hoTen: 1 });
        res.render("add-tamtru", { nhankhauList });
    } catch (error) {
        console.error("Error loading form:", error);
        res.status(500).send("Error loading form: " + error.message);
    }
});


app.post("/toquan/tamtru/add", ensureAuthenticated, ensureToQuan, async (req, res) => {
    try {
        const { nhanKhau, diaChiTamTru, tuNgay, denNgay, lyDo, trangThai } = req.body;
        
        // Validate inputs
        if (!nhanKhau || !diaChiTamTru || !tuNgay || !denNgay) {
            const nhankhauList = await NhanKhauCollection.find().sort({ hoTen: 1 });
            return res.render("add-tamtru", { 
                error: "Vui lòng nhập đầy đủ thông tin bắt buộc",
                formData: req.body,
                nhankhauList
            });
        }
        
        // Parse dates
        let parsedTuNgay = null;
        if (tuNgay) {
            if (tuNgay.includes('/')) {
                const [day, month, year] = tuNgay.split('/');
                parsedTuNgay = new Date(year, month - 1, day);
            } else {
                parsedTuNgay = new Date(tuNgay);
            }
        }
        
        let parsedDenNgay = null;
        if (denNgay) {
            if (denNgay.includes('/')) {
                const [day, month, year] = denNgay.split('/');
                parsedDenNgay = new Date(year, month - 1, day);
            } else {
                parsedDenNgay = new Date(denNgay);
            }
        }
        
        // Tạo đăng ký tạm trú mới
        const newTamTru = new TamTruCollection({
            nhanKhau,
            diaChiTamTru,
            tuNgay: parsedTuNgay,
            denNgay: parsedDenNgay,
            lyDo: lyDo || "",
            trangThai: trangThai || 'Đã duyệt'
        });
        
        await newTamTru.save();
        
        // Ghi lại biến đổi nhân khẩu
        const nhankhauInfo = await NhanKhauCollection.findById(nhanKhau);
        const bienDoi = new BienDoiNhanKhauCollection({
            nhanKhau: nhanKhau,
            hoKhau: nhankhauInfo.hoKhau,
            loaiThayDoi: 'Tạm trú',
            ngayThayDoi: new Date(),
            noiDung: `Đăng ký tạm trú cho ${nhankhauInfo.hoTen} từ ${tuNgay} đến ${denNgay}`,
            nguoiThucHien: req.session.name
        });
        await bienDoi.save();
        
        res.redirect("/toquan/tamtrutamvang");
    } catch (error) {
        console.error("Error adding temporary residence:", error);
        const nhankhauList = await NhanKhauCollection.find().sort({ hoTen: 1 });
        res.render("add-tamtru", { 
            error: "Lỗi khi thêm tạm trú: " + error.message,
            formData: req.body,
            nhankhauList
        });
    }
});

// Chi tiết tạm trú
app.get("/toquan/tamtru/:id", ensureAuthenticated, ensureToQuan, async (req, res) => {
    try {
        const tamTru = await TamTruCollection.findById(req.params.id).populate('nhanKhau');
        
        if (!tamTru) {
            return res.status(404).send("Không tìm thấy thông tin tạm trú");
        }
        
        res.render("tamtru-detail", { tamTru });
    } catch (error) {
        console.error("Error viewing tamtru:", error);
        res.status(500).send("Error viewing data: " + error.message);
    }
});

// Chỉnh sửa tạm trú
app.get("/toquan/tamtru/:id/edit", ensureAuthenticated, ensureToQuan, async (req, res) => {
    try {
        const tamTru = await TamTruCollection.findById(req.params.id);
        const nhankhauList = await NhanKhauCollection.find().sort({ hoTen: 1 });
        
        if (!tamTru) {
            return res.status(404).send("Không tìm thấy thông tin tạm trú");
        }
        
        // Format dates
        const tuNgay = tamTru.tuNgay 
            ? `${tamTru.tuNgay.getDate()}/${tamTru.tuNgay.getMonth() + 1}/${tamTru.tuNgay.getFullYear()}`
            : '';
            
        const denNgay = tamTru.denNgay 
            ? `${tamTru.denNgay.getDate()}/${tamTru.denNgay.getMonth() + 1}/${tamTru.denNgay.getFullYear()}`
            : '';
        
        const formData = {
            ...tamTru.toObject(),
            tuNgay,
            denNgay,
            nhanKhau: tamTru.nhanKhau.toString()
        };
        
        res.render("add-tamtru", { 
            formData,
            nhankhauList,
            isEditing: true
        });
    } catch (error) {
        console.error("Error editing tamtru:", error);
        res.status(500).send("Error loading edit form: " + error.message);
    }
});

app.post("/toquan/tamtru/:id/edit", ensureAuthenticated, ensureToQuan, async (req, res) => {
    try {
        const { nhanKhau, diaChiTamTru, tuNgay, denNgay, lyDo, trangThai } = req.body;
        
        // Validate inputs
        if (!nhanKhau || !diaChiTamTru || !tuNgay || !denNgay) {
            const nhankhauList = await NhanKhauCollection.find().sort({ hoTen: 1 });
            return res.render("add-tamtru", { 
                error: "Vui lòng nhập đầy đủ thông tin bắt buộc",
                formData: req.body,
                nhankhauList,
                isEditing: true
            });
        }
        
        // Parse dates
        let parsedTuNgay = null;
        if (tuNgay) {
            if (tuNgay.includes('/')) {
                const [day, month, year] = tuNgay.split('/');
                parsedTuNgay = new Date(year, month - 1, day);
            } else {
                parsedTuNgay = new Date(tuNgay);
            }
        }
        
        let parsedDenNgay = null;
        if (denNgay) {
            if (denNgay.includes('/')) {
                const [day, month, year] = denNgay.split('/');
                parsedDenNgay = new Date(year, month - 1, day);
            } else {
                parsedDenNgay = new Date(denNgay);
            }
        }
        
        // Update tạm trú
        const updatedTamTru = await TamTruCollection.findByIdAndUpdate(
            req.params.id,
            {
                nhanKhau,
                diaChiTamTru,
                tuNgay: parsedTuNgay,
                denNgay: parsedDenNgay,
                lyDo: lyDo || "",
                trangThai: trangThai || 'Đã duyệt'
            },
            { new: true }
        );
        
        if (!updatedTamTru) {
            return res.status(404).send("Không tìm thấy thông tin tạm trú");
        }
        
        res.redirect("/toquan/tamtrutamvang");
    } catch (error) {
        console.error("Error updating tamtru:", error);
        const nhankhauList = await NhanKhauCollection.find().sort({ hoTen: 1 });
        res.render("add-tamtru", { 
            error: "Lỗi khi cập nhật tạm trú: " + error.message,
            formData: req.body,
            nhankhauList,
            isEditing: true
        });
    }
});

// Xóa tạm trú
app.get("/toquan/tamtru/:id/delete", ensureAuthenticated, ensureToQuan, async (req, res) => {
    try {
        const tamTru = await TamTruCollection.findById(req.params.id).populate('nhanKhau');
        
        if (!tamTru) {
            return res.status(404).send("Không tìm thấy thông tin tạm trú");
        }
        
        // Ghi lại biến đổi nhân khẩu trước khi xóa
        const bienDoi = new BienDoiNhanKhauCollection({
            nhanKhau: tamTru.nhanKhau._id,
            loaiThayDoi: 'Tạm trú',
            ngayThayDoi: new Date(),
            noiDung: `Xóa đăng ký tạm trú của ${tamTru.nhanKhau.hoTen}`,
            nguoiThucHien: req.session.name
        });
        await bienDoi.save();
        
        // Xóa tạm trú
        await TamTruCollection.findByIdAndDelete(req.params.id);
        
        res.redirect("/toquan/tamtrutamvang");
    } catch (error) {
        console.error("Error deleting tamtru:", error);
        res.status(500).send("Error deleting record: " + error.message);
    }
});

// Thêm tạm vắng mới
app.get("/toquan/tamvang/add", ensureAuthenticated, ensureToQuan, async (req, res) => {
    try {
        const nhankhauList = await NhanKhauCollection.find().sort({ hoTen: 1 });
        res.render("add-tamvang", { nhankhauList });
    } catch (error) {
        console.error("Error loading form:", error);
        res.status(500).send("Error loading form: " + error.message);
    }
});

app.post("/toquan/tamvang/add", ensureAuthenticated, ensureToQuan, async (req, res) => {
    try {
        const { nhanKhau, noiTamTru, tuNgay, denNgay, lyDo, trangThai } = req.body;
        
        // Validate inputs
        if (!nhanKhau || !noiTamTru || !tuNgay || !denNgay) {
            const nhankhauList = await NhanKhauCollection.find().sort({ hoTen: 1 });
            return res.render("add-tamvang", { 
                error: "Vui lòng nhập đầy đủ thông tin bắt buộc",
                formData: req.body,
                nhankhauList
            });
        }
        
        // Parse dates
        let parsedTuNgay = null;
        if (tuNgay) {
            if (tuNgay.includes('/')) {
                const [day, month, year] = tuNgay.split('/');
                parsedTuNgay = new Date(year, month - 1, day);
            } else {
                parsedTuNgay = new Date(tuNgay);
            }
        }
        
        let parsedDenNgay = null;
        if (denNgay) {
            if (denNgay.includes('/')) {
                const [day, month, year] = denNgay.split('/');
                parsedDenNgay = new Date(year, month - 1, day);
            } else {
                parsedDenNgay = new Date(denNgay);
            }
        }
        
        // Tạo đăng ký tạm vắng mới
        const newTamVang = new TamVangCollection({
            nhanKhau,
            noiTamTru,
            tuNgay: parsedTuNgay,
            denNgay: parsedDenNgay,
            lyDo: lyDo || "",
            trangThai: trangThai || 'Đã duyệt'
        });
        
        await newTamVang.save();
        
        // Ghi lại biến đổi nhân khẩu
        const nhankhauInfo = await NhanKhauCollection.findById(nhanKhau);
        const bienDoi = new BienDoiNhanKhauCollection({
            nhanKhau: nhanKhau,
            hoKhau: nhankhauInfo.hoKhau,
            loaiThayDoi: 'Tạm vắng',
            ngayThayDoi: new Date(),
            noiDung: `Đăng ký tạm vắng cho ${nhankhauInfo.hoTen} từ ${tuNgay} đến ${denNgay}`,
            nguoiThucHien: req.session.name
        });
        await bienDoi.save();
        
        res.redirect("/toquan/tamtrutamvang");
    } catch (error) {
        console.error("Error adding temporary absence:", error);
        const nhankhauList = await NhanKhauCollection.find().sort({ hoTen: 1 });
        res.render("add-tamvang", { 
            error: "Lỗi khi thêm tạm vắng: " + error.message,
            formData: req.body,
            nhankhauList
        });
    }
});

// Chi tiết tạm vắng
app.get("/toquan/tamvang/:id", ensureAuthenticated, ensureToQuan, async (req, res) => {
    try {
        const tamVang = await TamVangCollection.findById(req.params.id).populate('nhanKhau');
        
        if (!tamVang) {
            return res.status(404).send("Không tìm thấy thông tin tạm vắng");
        }
        
        res.render("tamvang-detail", { tamVang });
    } catch (error) {
        console.error("Error viewing tamvang:", error);
        res.status(500).send("Error viewing data: " + error.message);
    }
});

// Chỉnh sửa tạm vắng
app.get("/toquan/tamvang/:id/edit", ensureAuthenticated, ensureToQuan, async (req, res) => {
    try {
        const tamVang = await TamVangCollection.findById(req.params.id);
        const nhankhauList = await NhanKhauCollection.find().sort({ hoTen: 1 });
        
        if (!tamVang) {
            return res.status(404).send("Không tìm thấy thông tin tạm vắng");
        }
        
        // Format dates
        const tuNgay = tamVang.tuNgay 
            ? `${tamVang.tuNgay.getDate()}/${tamVang.tuNgay.getMonth() + 1}/${tamVang.tuNgay.getFullYear()}`
            : '';
            
        const denNgay = tamVang.denNgay 
            ? `${tamVang.denNgay.getDate()}/${tamVang.denNgay.getMonth() + 1}/${tamVang.denNgay.getFullYear()}`
            : '';
        
        const formData = {
            ...tamVang.toObject(),
            tuNgay,
            denNgay,
            nhanKhau: tamVang.nhanKhau.toString()
        };
        
        res.render("add-tamvang", { 
            formData,
            nhankhauList,
            isEditing: true
        });
    } catch (error) {
        console.error("Error editing tamvang:", error);
        res.status(500).send("Error loading edit form: " + error.message);
    }
});

app.post("/toquan/tamvang/:id/edit", ensureAuthenticated, ensureToQuan, async (req, res) => {
    try {
        const { nhanKhau, noiTamTru, tuNgay, denNgay, lyDo, trangThai } = req.body;
        
        // Validate inputs
        if (!nhanKhau || !noiTamTru || !tuNgay || !denNgay) {
            const nhankhauList = await NhanKhauCollection.find().sort({ hoTen: 1 });
            return res.render("add-tamvang", { 
                error: "Vui lòng nhập đầy đủ thông tin bắt buộc",
                formData: req.body,
                nhankhauList,
                isEditing: true
            });
        }
        
        // Parse dates
        let parsedTuNgay = null;
        if (tuNgay) {
            if (tuNgay.includes('/')) {
                const [day, month, year] = tuNgay.split('/');
                parsedTuNgay = new Date(year, month - 1, day);
            } else {
                parsedTuNgay = new Date(tuNgay);
            }
        }
        
        let parsedDenNgay = null;
        if (denNgay) {
            if (denNgay.includes('/')) {
                const [day, month, year] = denNgay.split('/');
                parsedDenNgay = new Date(year, month - 1, day);
            } else {
                parsedDenNgay = new Date(denNgay);
            }
        }
        
        // Update tạm vắng
        const updatedTamVang = await TamVangCollection.findByIdAndUpdate(
            req.params.id,
            {
                nhanKhau,
                noiTamTru,
                tuNgay: parsedTuNgay,
                denNgay: parsedDenNgay,
                lyDo: lyDo || "",
                trangThai: trangThai || 'Đã duyệt'
            },
            { new: true }
        );
        
        if (!updatedTamVang) {
            return res.status(404).send("Không tìm thấy thông tin tạm vắng");
        }
        
        res.redirect("/toquan/tamtrutamvang");
    } catch (error) {
        console.error("Error updating tamvang:", error);
        const nhankhauList = await NhanKhauCollection.find().sort({ hoTen: 1 });
        res.render("add-tamvang", { 
            error: "Lỗi khi cập nhật tạm vắng: " + error.message,
            formData: req.body,
            nhankhauList,
            isEditing: true
        });
    }
});

// Xóa tạm vắng
app.get("/toquan/tamvang/:id/delete", ensureAuthenticated, ensureToQuan, async (req, res) => {
    try {
        const tamVang = await TamVangCollection.findById(req.params.id).populate('nhanKhau');
        
        if (!tamVang) {
            return res.status(404).send("Không tìm thấy thông tin tạm vắng");
        }
        
        // Ghi lại biến đổi nhân khẩu trước khi xóa
        const bienDoi = new BienDoiNhanKhauCollection({
            nhanKhau: tamVang.nhanKhau._id,
            loaiThayDoi: 'Tạm vắng',
            ngayThayDoi: new Date(),
            noiDung: `Xóa đăng ký tạm vắng của ${tamVang.nhanKhau.hoTen}`,
            nguoiThucHien: req.session.name
        });
        await bienDoi.save();
        
        // Xóa tạm vắng
        await TamVangCollection.findByIdAndDelete(req.params.id);
        
        res.redirect("/toquan/tamtrutamvang");
    } catch (error) {
        console.error("Error deleting tamvang:", error);
        res.status(500).send("Error deleting record: " + error.message);
    }
});

// Thống kê dân cư
app.get("/toquan/thongke", ensureAuthenticated, ensureToQuan, async (req, res) => {
    try {
        // Thống kê tổng số
        const totalHoKhau = await HoKhauCollection.countDocuments();
        const totalNhanKhau = await NhanKhauCollection.countDocuments();
        const totalTamTru = await TamTruCollection.countDocuments({ trangThai: 'Đã duyệt' });
        const totalTamVang = await TamVangCollection.countDocuments({ trangThai: 'Đã duyệt' });
        
        // Thống kê giới tính
        const maleCount = await NhanKhauCollection.countDocuments({ gioiTinh: 'Nam' });
        const femaleCount = await NhanKhauCollection.countDocuments({ gioiTinh: 'Nữ' });
        
        // Thống kê theo độ tuổi
        const currentYear = new Date().getFullYear();
        
        // Dưới 18 tuổi
        const under18Count = await NhanKhauCollection.countDocuments({
            ngaySinh: { $gt: new Date(`${currentYear-18}-01-01`) }
        });
        
        // Từ 18 đến 60 tuổi
        const adult18to60Count = await NhanKhauCollection.countDocuments({
            ngaySinh: { 
                $lte: new Date(`${currentYear-18}-01-01`),
                $gt: new Date(`${currentYear-60}-01-01`)
            }
        });
        
        // Trên 60 tuổi
        const over60Count = await NhanKhauCollection.countDocuments({
            ngaySinh: { $lte: new Date(`${currentYear-60}-01-01`) }
        });
        
        // Biến động nhân khẩu theo tháng
        const monthLabels = [];
        const populationChanges = [];
        
        // Tính toán cho 6 tháng gần nhất
        for (let i = 5; i >= 0; i--) {
            const date = new Date();
            date.setMonth(date.getMonth() - i);
            
            const monthYear = `${date.getMonth()+1}/${date.getFullYear()}`;
            monthLabels.push(monthYear);
            
            const startOfMonth = new Date(date.getFullYear(), date.getMonth(), 1);
            const endOfMonth = new Date(date.getFullYear(), date.getMonth() + 1, 0);
            
            const changes = await BienDoiNhanKhauCollection.countDocuments({
                ngayThayDoi: {
                    $gte: startOfMonth,
                    $lte: endOfMonth
                }
            });
            
            populationChanges.push(changes);
        }
        
        res.render("thongke-dancu", {
            totalHoKhau,
            totalNhanKhau,
            totalTamTru,
            totalTamVang,
            maleCount,
            femaleCount,
            under18Count,
            adult18to60Count,
            over60Count,
            monthLabels,
            populationChanges
        });
    } catch (error) {
        console.error("Error generating statistics:", error);
        res.status(500).send("Error generating statistics: " + error.message);
    }
});

// ================================
// API TỔ TRƯỞNG (TOQUAN) với TOKEN  
// ================================

// API lấy thống kê dashboard tổ trưởng
app.get("/api/toquan/dashboard", ensureAuthenticated, ensureToQuan, async (req, res) => {
    try {
        console.log("API ToQuan Dashboard request from user:", req.session.name);

        // Tạo JWT token
        const token = jwt.sign({
            userId: req.session.userId,
            name: req.session.name,
            role: req.session.role,
            sessionId: req.sessionID,
            iat: Math.floor(Date.now() / 1000),
            exp: Math.floor(Date.now() / 1000) + (24 * 60 * 60)
        }, SECRET);

        // Lấy số liệu thống kê từ database
        const totalHoKhau = await HoKhauCollection.countDocuments();
        const totalNhanKhau = await NhanKhauCollection.countDocuments();
        const totalTamTru = await TamTruCollection.countDocuments();
        const totalTamVang = await TamVangCollection.countDocuments();
        
        // Thống kê giới tính
        const maleCount = await NhanKhauCollection.countDocuments({ gioiTinh: 'Nam' });
        const femaleCount = await NhanKhauCollection.countDocuments({ gioiTinh: 'Nữ' });
        
        // Lấy dữ liệu biến đổi nhân khẩu gần đây
        const recentChanges = await BienDoiNhanKhauCollection.find()
            .sort({ ngayThayDoi: -1 })
            .limit(5)
            .populate('nhanKhau')
            .populate('hoKhau');

        res.json({
            success: true,
            timestamp: new Date().toISOString(),
            auth: {
                token: token,
                tokenType: "Bearer",
                expiresIn: 86400,
                user: {
                    id: req.session.userId,
                    name: req.session.name,
                    role: req.session.role
                }
            },
            data: {
                statistics: {
                    totalHoKhau,
                    totalNhanKhau,
                    totalTamTru,
                    totalTamVang,
                    maleCount,
                    femaleCount,
                    malePercentage: totalNhanKhau > 0 ? ((maleCount / totalNhanKhau) * 100).toFixed(1) : 0,
                    femalePercentage: totalNhanKhau > 0 ? ((femaleCount / totalNhanKhau) * 100).toFixed(1) : 0
                },
                recentChanges: recentChanges.map(change => ({
                    _id: change._id,
                    loaiThayDoi: change.loaiThayDoi,
                    noiDung: change.noiDung,
                    ngayThayDoi: change.ngayThayDoi,
                    nguoiThucHien: change.nguoiThucHien,
                    nhanKhau: change.nhanKhau ? {
                        hoTen: change.nhanKhau.hoTen,
                        gioiTinh: change.nhanKhau.gioiTinh
                    } : null,
                    hoKhau: change.hoKhau ? {
                        soHoKhau: change.hoKhau.soHoKhau,
                        hoTenChuHo: change.hoKhau.hoTenChuHo
                    } : null
                }))
            }
        });
        
    } catch (error) {
        console.error("ToQuan Dashboard API error:", error);
        res.status(500).json({
            success: false,
            error: "Error loading dashboard data",
            message: error.message
        });
    }
});

// API lấy danh sách hộ khẩu và nhân khẩu
app.get("/api/toquan/hokhau-nhankhau", ensureAuthenticated, ensureToQuan, async (req, res) => {
    try {
        const token = jwt.sign({
            userId: req.session.userId,
            name: req.session.name,
            role: req.session.role,
            iat: Math.floor(Date.now() / 1000),
            exp: Math.floor(Date.now() / 1000) + (24 * 60 * 60)
        }, SECRET);

        // Lấy danh sách hộ khẩu với thành viên
        const hokhauList = await HoKhauCollection.find().sort({ soHoKhau: 1 });
        const hokhauWithMembers = [];
        
        for (const hokhau of hokhauList) {
            const memberCount = await NhanKhauCollection.countDocuments({ hoKhau: hokhau._id });
            const members = await NhanKhauCollection.find({ hoKhau: hokhau._id }).sort({ quanHeVoiChuHo: 1 });
            
            hokhauWithMembers.push({
                _id: hokhau._id,
                soHoKhau: hokhau.soHoKhau,
                hoTenChuHo: hokhau.hoTenChuHo,
                diaChi: hokhau.diaChi,
                ngayLamHoKhau: hokhau.ngayLamHoKhau,
                khuVuc: hokhau.khuVuc,
                ghiChu: hokhau.ghiChu,
                memberCount,
                members: members.map(member => ({
                    _id: member._id,
                    hoTen: member.hoTen,
                    gioiTinh: member.gioiTinh,
                    ngaySinh: member.ngaySinh,
                    quanHeVoiChuHo: member.quanHeVoiChuHo,
                    cccd: member.cccd,
                    ngheNghiep: member.ngheNghiep
                }))
            });
        }
        
        // Lấy tất cả nhân khẩu
        const nhankhauList = await NhanKhauCollection.find()
            .populate('hoKhau')
            .sort({ hoTen: 1 });

        res.json({
            success: true,
            timestamp: new Date().toISOString(),
            auth: {
                token: token,
                tokenType: "Bearer",
                expiresIn: 86400
            },
            data: {
                hokhauList: hokhauWithMembers,
                nhankhauList: nhankhauList.map(nk => ({
                    _id: nk._id,
                    hoTen: nk.hoTen,
                    gioiTinh: nk.gioiTinh,
                    ngaySinh: nk.ngaySinh,
                    cccd: nk.cccd,
                    ngheNghiep: nk.ngheNghiep,
                    quanHeVoiChuHo: nk.quanHeVoiChuHo,
                    hoKhau: nk.hoKhau ? {
                        soHoKhau: nk.hoKhau.soHoKhau,
                        hoTenChuHo: nk.hoKhau.hoTenChuHo
                    } : null
                })),
                statistics: {
                    totalHoKhau: hokhauList.length,
                    totalNhanKhau: nhankhauList.length
                }
            }
        });
        
    } catch (error) {
        console.error("HoKhau-NhanKhau API error:", error);
        res.status(500).json({
            success: false,
            error: "Error loading household data"
        });
    }
});

// API tạo hộ khẩu mới
app.post("/api/toquan/hokhau/create", ensureAuthenticated, ensureToQuan, async (req, res) => {
    try {
        const { soHoKhau, hoTenChuHo, diaChi, ngayLamHoKhau, khuVuc, ghiChu, ngaySinhChuHo, gioiTinhChuHo } = req.body;
        const ngaySinh = new Date(ngaySinhChuHo);

        if (!soHoKhau || !hoTenChuHo || !diaChi || !ngaySinhChuHo || isNaN(ngaySinh.getTime()) || !['Nam', 'Nữ'].includes(gioiTinhChuHo)) {
            return res.status(400).json({
                success: false,
                error: "Vui lòng điền đầy đủ thông tin bắt buộc"
            });
        }
        
        // Kiểm tra số hộ khẩu đã tồn tại
        const existingHoKhau = await HoKhauCollection.findOne({ soHoKhau });
        if (existingHoKhau) {
            return res.status(400).json({
                success: false,
                error: "Số hộ khẩu đã tồn tại"
            });
        }
        
        // Parse date
        let parsedDate = new Date();
        if (ngayLamHoKhau && ngayLamHoKhau.includes('/')) {
            const [day, month, year] = ngayLamHoKhau.split('/');
            parsedDate = new Date(year, month - 1, day);
        }
        
        // Tạo hộ khẩu mới
        const newHoKhau = new HoKhauCollection({
            soHoKhau,
            hoTenChuHo,
            diaChi,
            ngayLamHoKhau: parsedDate,
            khuVuc: khuVuc || "",
            ghiChu: ghiChu || ""
        });
        
        const chuHo = new NhanKhauCollection({
            hoTen: hoTenChuHo, ngaySinh, gioiTinh: gioiTinhChuHo,
            hoKhau: newHoKhau._id, quanHeVoiChuHo: 'Chủ hộ',
            ngayDangKyThuongTru: parsedDate
        });
        await chuHo.validate();
        await newHoKhau.save();
        try {
            await chuHo.save();
        } catch (error) {
            await HoKhauCollection.deleteOne({ _id: newHoKhau._id });
            throw error;
        }

        // Ghi lại biến đổi
        const bienDoi = new BienDoiNhanKhauCollection({
            hoKhau: newHoKhau._id,
            loaiThayDoi: 'Thêm mới',
            ngayThayDoi: new Date(),
            noiDung: `Thêm mới hộ khẩu số ${soHoKhau}`,
            nguoiThucHien: req.session.name
        });
        await bienDoi.save();
        
        const token = jwt.sign({
            userId: req.session.userId,
            name: req.session.name,
            role: req.session.role,
            iat: Math.floor(Date.now() / 1000),
            exp: Math.floor(Date.now() / 1000) + (24 * 60 * 60)
        }, SECRET);
        
        res.json({
            success: true,
            message: "Tạo hộ khẩu thành công",
            token: token,
            data: newHoKhau
        });
        
    } catch (error) {
        console.error("Error creating household:", error);
        res.status(500).json({
            success: false,
            error: "Lỗi khi tạo hộ khẩu"
        });
    }
});

// API tạo nhân khẩu mới
app.post("/api/toquan/nhankhau/create", ensureAuthenticated, ensureToQuan, async (req, res) => {
    try {
        const { 
            hoTen, biDanh, ngaySinh, gioiTinh, noiSinh, nguyenQuan, 
            danToc, tonGiao, ngheNghiep, noiLamViec, cccd, ngayCap, 
            noiCap, hoKhau, quanHeVoiChuHo, ngayDangKyThuongTru, diaChiTruoc, ghiChu 
        } = req.body;
        
        if (!hoTen || !ngaySinh || !gioiTinh || !hoKhau || !quanHeVoiChuHo) {
            return res.status(400).json({
                success: false,
                error: "Vui lòng nhập đầy đủ thông tin bắt buộc"
            });
        }
        
        // Parse dates
        let parsedNgaySinh = null;
        if (ngaySinh && ngaySinh.includes('/')) {
            const [day, month, year] = ngaySinh.split('/');
            parsedNgaySinh = new Date(year, month - 1, day);
        }
        
        let parsedNgayCap = null;
        if (ngayCap && ngayCap.includes('/')) {
            const [day, month, year] = ngayCap.split('/');
            parsedNgayCap = new Date(year, month - 1, day);
        }
        
        let parsedNgayDangKyThuongTru = new Date();
        if (ngayDangKyThuongTru && ngayDangKyThuongTru.includes('/')) {
            const [day, month, year] = ngayDangKyThuongTru.split('/');
            parsedNgayDangKyThuongTru = new Date(year, month - 1, day);
        }
        
        // Tạo nhân khẩu mới
        const newNhanKhau = new NhanKhauCollection({
            hoTen,
            biDanh: biDanh || "",
            ngaySinh: parsedNgaySinh,
            gioiTinh,
            noiSinh: noiSinh || "",
            nguyenQuan: nguyenQuan || "",
            danToc: danToc || "Kinh",
            tonGiao: tonGiao || "Không",
            ngheNghiep: ngheNghiep || "",
            noiLamViec: noiLamViec || "",
            cccd: cccd || "",
            ngayCap: parsedNgayCap,
            noiCap: noiCap || "",
            hoKhau,
            quanHeVoiChuHo,
            ngayDangKyThuongTru: parsedNgayDangKyThuongTru,
            diaChiTruoc: diaChiTruoc || "",
            ghiChu: ghiChu || ""
        });
        
        await newNhanKhau.save();
        
        // Lấy thông tin hộ khẩu và ghi lại biến đổi
        const hokhauInfo = await HoKhauCollection.findById(hoKhau);
        const bienDoi = new BienDoiNhanKhauCollection({
            nhanKhau: newNhanKhau._id,
            hoKhau: hoKhau,
            loaiThayDoi: 'Thêm mới',
            ngayThayDoi: new Date(),
            noiDung: `Thêm mới nhân khẩu ${hoTen} vào hộ khẩu số ${hokhauInfo.soHoKhau}`,
            nguoiThucHien: req.session.name
        });
        await bienDoi.save();
        
        const token = jwt.sign({
            userId: req.session.userId,
            name: req.session.name,
            role: req.session.role,
            iat: Math.floor(Date.now() / 1000),
            exp: Math.floor(Date.now() / 1000) + (24 * 60 * 60)
        }, SECRET);
        
        res.json({
            success: true,
            message: "Tạo nhân khẩu thành công",
            token: token,
            data: newNhanKhau
        });
        
    } catch (error) {
        console.error("Error creating resident:", error);
        res.status(500).json({
            success: false,
            error: "Lỗi khi tạo nhân khẩu"
        });
    }
});

// API lấy danh sách tạm trú tạm vắng
app.get("/api/toquan/tamtrutamvang", ensureAuthenticated, ensureToQuan, async (req, res) => {
    try {
        const token = jwt.sign({
            userId: req.session.userId,
            name: req.session.name,
            role: req.session.role,
            iat: Math.floor(Date.now() / 1000),
            exp: Math.floor(Date.now() / 1000) + (24 * 60 * 60)
        }, SECRET);

        const tamTruList = await TamTruCollection.find()
            .populate('nhanKhau')
            .sort({ tuNgay: -1 });
            
        const tamVangList = await TamVangCollection.find()
            .populate('nhanKhau')
            .sort({ tuNgay: -1 });

        res.json({
            success: true,
            timestamp: new Date().toISOString(),
            auth: {
                token: token,
                tokenType: "Bearer",
                expiresIn: 86400
            },
            data: {
                tamTruList: tamTruList.map(item => ({
                    _id: item._id,
                    diaChiTamTru: item.diaChiTamTru,
                    tuNgay: item.tuNgay,
                    denNgay: item.denNgay,
                    lyDo: item.lyDo,
                    trangThai: item.trangThai,
                    nhanKhau: item.nhanKhau ? {
                        hoTen: item.nhanKhau.hoTen,
                        gioiTinh: item.nhanKhau.gioiTinh,
                        cccd: item.nhanKhau.cccd
                    } : null
                })),
                tamVangList: tamVangList.map(item => ({
                    _id: item._id,
                    noiTamTru: item.noiTamTru,
                    tuNgay: item.tuNgay,
                    denNgay: item.denNgay,
                    lyDo: item.lyDo,
                    trangThai: item.trangThai,
                    nhanKhau: item.nhanKhau ? {
                        hoTen: item.nhanKhau.hoTen,
                        gioiTinh: item.nhanKhau.gioiTinh,
                        cccd: item.nhanKhau.cccd
                    } : null
                })),
                statistics: {
                    totalTamTru: tamTruList.length,
                    totalTamVang: tamVangList.length,
                    activeTamTru: tamTruList.filter(t => t.trangThai === 'Đã duyệt').length,
                    activeTamVang: tamVangList.filter(t => t.trangThai === 'Đã duyệt').length
                }
            }
        });
        
    } catch (error) {
        console.error("TamTruTamVang API error:", error);
        res.status(500).json({
            success: false,
            error: "Error loading temporary residence data"
        });
    }
});

// API lấy thống kê dân cư
app.get("/api/toquan/thongke", ensureAuthenticated, ensureToQuan, async (req, res) => {
    try {
        const token = jwt.sign({
            userId: req.session.userId,
            name: req.session.name,
            role: req.session.role,
            iat: Math.floor(Date.now() / 1000),
            exp: Math.floor(Date.now() / 1000) + (24 * 60 * 60)
        }, SECRET);

        // Thống kê tổng số
        const totalHoKhau = await HoKhauCollection.countDocuments();
        const totalNhanKhau = await NhanKhauCollection.countDocuments();
        const totalTamTru = await TamTruCollection.countDocuments({ trangThai: 'Đã duyệt' });
        const totalTamVang = await TamVangCollection.countDocuments({ trangThai: 'Đã duyệt' });
        
        // Thống kê giới tính
        const maleCount = await NhanKhauCollection.countDocuments({ gioiTinh: 'Nam' });
        const femaleCount = await NhanKhauCollection.countDocuments({ gioiTinh: 'Nữ' });
        
        // Thống kê theo độ tuổi
        const currentYear = new Date().getFullYear();
        const under18Count = await NhanKhauCollection.countDocuments({
            ngaySinh: { $gt: new Date(`${currentYear-18}-01-01`) }
        });
        const adult18to60Count = await NhanKhauCollection.countDocuments({
            ngaySinh: { 
                $lte: new Date(`${currentYear-18}-01-01`),
                $gt: new Date(`${currentYear-60}-01-01`)
            }
        });
        const over60Count = await NhanKhauCollection.countDocuments({
            ngaySinh: { $lte: new Date(`${currentYear-60}-01-01`) }
        });
        
        // Biến động nhân khẩu theo tháng (6 tháng gần nhất)
        const monthlyStats = [];
        const today = new Date();
        
        for (let i = 5; i >= 0; i--) {
            const month = new Date(today.getFullYear(), today.getMonth() - i, 1);
            const nextMonth = new Date(today.getFullYear(), today.getMonth() - i + 1, 1);
            const monthLabel = `T${month.getMonth()+1}/${month.getFullYear()}`;
            
            const changes = await BienDoiNhanKhauCollection.countDocuments({
                ngayThayDoi: {
                    $gte: month,
                    $lt: nextMonth
                }
            });
            
            monthlyStats.push({
                month: monthLabel,
                changes: changes
            });
        }

        res.json({
            success: true,
            timestamp: new Date().toISOString(),
            auth: {
                token: token,
                tokenType: "Bearer",
                expiresIn: 86400
            },
            data: {
                overview: {
                    totalHoKhau,
                    totalNhanKhau,
                    totalTamTru,
                    totalTamVang
                },
                demographics: {
                    maleCount,
                    femaleCount,
                    malePercentage: totalNhanKhau > 0 ? ((maleCount / totalNhanKhau) * 100).toFixed(1) : 0,
                    femalePercentage: totalNhanKhau > 0 ? ((femaleCount / totalNhanKhau) * 100).toFixed(1) : 0,
                    under18Count,
                    adult18to60Count,
                    over60Count,
                    under18Percentage: totalNhanKhau > 0 ? ((under18Count / totalNhanKhau) * 100).toFixed(1) : 0,
                    adult18to60Percentage: totalNhanKhau > 0 ? ((adult18to60Count / totalNhanKhau) * 100).toFixed(1) : 0,
                    over60Percentage: totalNhanKhau > 0 ? ((over60Count / totalNhanKhau) * 100).toFixed(1) : 0
                },
                monthlyStats: monthlyStats,
                charts: {
                    genderChart: [
                        { name: 'Nam', value: maleCount, color: '#007bff' },
                        { name: 'Nữ', value: femaleCount, color: '#e83e8c' }
                    ],
                    ageChart: [
                        { name: 'Dưới 18 tuổi', value: under18Count, color: '#28a745' },
                        { name: '18-60 tuổi', value: adult18to60Count, color: '#ffc107' },
                        { name: 'Trên 60 tuổi', value: over60Count, color: '#dc3545' }
                    ],
                    monthlyChart: monthlyStats
                }
            }
        });
        
    } catch (error) {
        console.error("ThongKe ToQuan API error:", error);
        res.status(500).json({
            success: false,
            error: "Error generating statistics"
        });
    }
});

// API lấy danh sách phản ánh (báo cáo)
app.get("/api/toquan/bao-cao", ensureAuthenticated, ensureToQuan, async (req, res) => {
    try {
        const { page = 1, limit = 12, status, category } = req.query;
        const skip = (parseInt(page) - 1) * parseInt(limit);
        
        // Build filter
        let filter = {};
        if (status && status !== 'all') filter.status = status;
        if (category && category !== 'all') filter.category = category;
        
        const token = jwt.sign({
            userId: req.session.userId,
            name: req.session.name,
            role: req.session.role,
            iat: Math.floor(Date.now() / 1000),
            exp: Math.floor(Date.now() / 1000) + (24 * 60 * 60)
        }, SECRET);

        // Get feedback with pagination
        const feedbackList = await FeedbackCollection.find(filter)
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(parseInt(limit));
            
        const totalCount = await FeedbackCollection.countDocuments(filter);
        const totalPages = Math.ceil(totalCount / parseInt(limit));
        
        // Count by status
        const pendingCount = await FeedbackCollection.countDocuments({ status: 'pending' });
        const inProgressCount = await FeedbackCollection.countDocuments({ status: 'in-progress' });
        const resolvedCount = await FeedbackCollection.countDocuments({ status: 'resolved' });
        const rejectedCount = await FeedbackCollection.countDocuments({ status: 'rejected' });

        res.json({
            success: true,
            timestamp: new Date().toISOString(),
            auth: {
                token: token,
                tokenType: "Bearer",
                expiresIn: 86400
            },
            data: {
                feedbackList: feedbackList.map(feedback => ({
                    _id: feedback._id,
                    resident: feedback.resident,
                    apartment: feedback.apartment,
                    title: feedback.title,
                    description: feedback.description,
                    category: feedback.category,
                    status: feedback.status,
                    createdAt: feedback.createdAt,
                    updatedAt: feedback.updatedAt,
                    response: feedback.response
                })),
                pagination: {
                    currentPage: parseInt(page),
                    totalPages: totalPages,
                    totalCount: totalCount,
                    limit: parseInt(limit)
                },
                statistics: {
                    pendingCount,
                    inProgressCount,
                    resolvedCount,
                    rejectedCount,
                    totalCount: pendingCount + inProgressCount + resolvedCount + rejectedCount
                }
            }
        });
        
    } catch (error) {
        console.error("BaoCao ToQuan API error:", error);
        res.status(500).json({
            success: false,
            error: "Error loading feedback data"
        });
    }
});

// API cập nhật phản hồi cho feedback
app.post("/api/toquan/bao-cao/respond", ensureAuthenticated, ensureToQuan, async (req, res) => {
    try {
        const { feedbackId, status, responseText } = req.body;
        
        if (!feedbackId || !status) {
            return res.status(400).json({
                success: false,
                error: "Thiếu thông tin bắt buộc"
            });
        }
        
        const feedback = await FeedbackCollection.findById(feedbackId);
        if (!feedback) {
            return res.status(404).json({
                success: false,
                error: "Phản ánh không tồn tại"
            });
        }
        
        feedback.status = status;
        if (responseText && responseText.trim() !== '') {
            feedback.response = {
                text: responseText,
                respondedBy: req.session.name,
                respondedAt: new Date()
            };
        }
        feedback.updatedAt = new Date();
        
        await feedback.save();
        
        const token = jwt.sign({
            userId: req.session.userId,
            name: req.session.name,
            role: req.session.role,
            iat: Math.floor(Date.now() / 1000),
            exp: Math.floor(Date.now() / 1000) + (24 * 60 * 60)
        }, SECRET);
        
        res.json({
            success: true,
            message: "Phản hồi đã được gửi thành công",
            token: token,
            data: {
                feedback: {
                    _id: feedback._id,
                    status: feedback.status,
                    response: feedback.response,
                    updatedAt: feedback.updatedAt
                }
            }
        });
        
    } catch (error) {
        console.error("Error responding to feedback:", error);
        res.status(500).json({
            success: false,
            error: "Lỗi khi gửi phản hồi"
        });
    }
});

// ================================
// API CƯ DÂN (CUDAN) với TOKEN  
// ================================

// API lấy thông tin dashboard cư dân
app.get("/api/cudan/dashboard", ensureAuthenticated, ensureCuDan, async (req, res) => {
    try {
        console.log("API CuDan Dashboard request from user:", req.session.name);

        const token = jwt.sign({
            userId: req.session.userId,
            name: req.session.name,
            role: req.session.role,
            sessionId: req.sessionID,
            iat: Math.floor(Date.now() / 1000),
            exp: Math.floor(Date.now() / 1000) + (24 * 60 * 60)
        }, SECRET);

        const residentInfo = { name: req.session.name, apartment: req.residentApartment };
        const { fees: allFees, payments: paidFees, unpaidFees: unpaidFeesList }
            = await loadResidentFeeActivity(req, { hanThanhToan: -1 });

        const upcomingFees = unpaidFeesList.map(fee => ({
            _id: fee._id,
            name: fee.tenKhoanThu,
            amount: fee.soTien,
            dueDate: fee.hanThanhToan,
            dueDateFormatted: fee.hanThanhToan ? new Date(fee.hanThanhToan).toLocaleDateString('vi-VN') : 'Không giới hạn',
            type: fee.loaiKhoanThu === 0 ? 'Bắt buộc' : 'Tự nguyện',
            description: fee.moTa,
            isOverdue: fee.hanThanhToan && new Date(fee.hanThanhToan) < new Date()
        }));
        
        const recentPayments = paidFees.slice(0, 5).map(payment => ({
            _id: payment._id,
            name: payment.khoanThu ? payment.khoanThu.tenKhoanThu : 'Không xác định',
            amount: payment.soTien,
            paymentDate: payment.ngayNop,
            paymentDateFormatted: new Date(payment.ngayNop).toLocaleDateString('vi-VN'),
            status: payment.trangThai,
            statusText: payment.trangThai === 'on-time' ? 'Đúng hạn' : 
                       payment.trangThai === 'late' ? 'Trễ hạn' : 'Đóng một phần',
            paymentMethod: payment.phuongThucThanhToan,
            paymentMethodText: payment.phuongThucThanhToan === 'cash' ? 'Tiền mặt' : 
                              payment.phuongThucThanhToan === 'bank' ? 'Chuyển khoản' : 
                              payment.phuongThucThanhToan === 'qr' ? 'Quét mã QR' : payment.phuongThucThanhToan
        }));
        
        const totalFees = allFees.length;
        const paidFeesCount = paidFees.length;
        const unpaidFeesCount = unpaidFeesList.length;
        const totalPaidAmount = paidFees.reduce((sum, payment) => sum + payment.soTien, 0);
        const totalUnpaidAmount = unpaidFeesList.reduce((sum, fee) => sum + fee.soTien, 0);

        res.json({
            success: true,
            timestamp: new Date().toISOString(),
            auth: {
                token: token,
                tokenType: "Bearer",
                expiresIn: 86400,
                user: {
                    id: req.session.userId,
                    name: req.session.name,
                    role: req.session.role,
                    apartment: req.residentApartment
                }
            },
            data: {
                residentInfo: residentInfo,
                statistics: {
                    totalFees: totalFees,
                    paidFees: paidFeesCount,
                    unpaidFees: unpaidFeesCount,
                    totalPaidAmount: totalPaidAmount,
                    totalUnpaidAmount: totalUnpaidAmount,
                    paymentRate: totalFees > 0 ? ((paidFeesCount / totalFees) * 100).toFixed(1) : 0
                },
                upcomingFees: upcomingFees,
                recentPayments: recentPayments,
                alerts: {
                    overdueCount: upcomingFees.filter(fee => fee.isOverdue).length,
                    dueThisWeek: upcomingFees.filter(fee => {
                        if (!fee.dueDate) return false;
                        const weekFromNow = new Date();
                        weekFromNow.setDate(weekFromNow.getDate() + 7);
                        return new Date(fee.dueDate) <= weekFromNow && !fee.isOverdue;
                    }).length
                }
            }
        });
        
    } catch (error) {
        console.error("CuDan Dashboard API error:", error);
        res.status(500).json({
            success: false,
            error: "Error loading dashboard data",
            message: error.message
        });
    }
});

app.get("/api/cudan/khoan-thu", ensureAuthenticated, ensureCuDan, async (req, res) => {
    try {
        const token = jwt.sign({
            userId: req.session.userId,
            name: req.session.name,
            role: req.session.role,
            iat: Math.floor(Date.now() / 1000),
            exp: Math.floor(Date.now() / 1000) + (24 * 60 * 60)
        }, SECRET);

        const { unpaidFees: unpaidKhoanThuList } = await loadResidentFeeActivity(req, { ngayTao: -1 });

        const formattedKhoanThu = unpaidKhoanThuList.map(khoanThu => ({
            _id: khoanThu._id,
            maKhoanThu: khoanThu.maKhoanThu,
            tenKhoanThu: khoanThu.tenKhoanThu,
            soTien: khoanThu.soTien,
            soTienFormatted: khoanThu.soTien.toLocaleString('vi-VN') + ' VNĐ',
            loaiKhoanThu: khoanThu.loaiKhoanThu,
            loaiKhoanThuText: khoanThu.loaiKhoanThu === 0 ? 'Bắt buộc' : 'Tự nguyện',
            ngayTao: khoanThu.ngayTao,
            ngayTaoFormatted: new Date(khoanThu.ngayTao).toLocaleDateString('vi-VN'),
            hanThanhToan: khoanThu.hanThanhToan,
            hanThanhToanFormatted: khoanThu.hanThanhToan ? 
                new Date(khoanThu.hanThanhToan).toLocaleDateString('vi-VN') : 'Không giới hạn',
            moTa: khoanThu.moTa,
            isOverdue: khoanThu.hanThanhToan && new Date(khoanThu.hanThanhToan) < new Date(),
            daysUntilDue: khoanThu.hanThanhToan ? 
                Math.ceil((new Date(khoanThu.hanThanhToan) - new Date()) / (1000 * 60 * 60 * 24)) : null
        }));

        res.json({
            success: true,
            timestamp: new Date().toISOString(),
            auth: {
                token: token,
                tokenType: "Bearer",
                expiresIn: 86400
            },
            data: {
                khoanThuList: formattedKhoanThu,
                statistics: {
                    totalUnpaid: formattedKhoanThu.length,
                    totalAmount: formattedKhoanThu.reduce((sum, kt) => sum + kt.soTien, 0),
                    overdueCount: formattedKhoanThu.filter(kt => kt.isOverdue).length,
                    mandatoryCount: formattedKhoanThu.filter(kt => kt.loaiKhoanThu === 0).length,
                    voluntaryCount: formattedKhoanThu.filter(kt => kt.loaiKhoanThu === 1).length
                },
                userInfo: {
                    name: req.session.name,
                    apartment: req.residentApartment
                }
            }
        });
        
    } catch (error) {
        console.error("CuDan KhoanThu API error:", error);
        res.status(500).json({
            success: false,
            error: "Error loading payment fees"
        });
    }
});

app.post("/api/cudan/khoan-thu/thanh-toan", ensureAuthenticated, ensureCuDan, async (req, res) => {
    try {
        const { fee: khoanThu, payment: newPayment } = await recordResidentPayment(req);
        
        const token = jwt.sign({
            userId: req.session.userId,
            name: req.session.name,
            role: req.session.role,
            iat: Math.floor(Date.now() / 1000),
            exp: Math.floor(Date.now() / 1000) + (24 * 60 * 60)
        }, SECRET);
        
        res.json({
            success: true,
            message: `Thanh toán khoản phí "${khoanThu.tenKhoanThu}" thành công!`,
            token: token,
            data: {
                payment: {
                    _id: newPayment._id,
                    khoanThu: {
                        _id: khoanThu._id,
                        tenKhoanThu: khoanThu.tenKhoanThu,
                        soTien: khoanThu.soTien
                    },
                    soTien: newPayment.soTien,
                    ngayNop: newPayment.ngayNop,
                    ngayNopFormatted: new Date(newPayment.ngayNop).toLocaleDateString('vi-VN'),
                    phuongThucThanhToan: newPayment.phuongThucThanhToan,
                    trangThai: newPayment.trangThai,
                    trangThaiText: newPayment.trangThai === 'on-time' ? 'Đúng hạn' : 'Trễ hạn'
                }
            }
        });
        
    } catch (error) {
        if (error.status) return res.status(error.status).json({ success: false, error: error.message });

        console.error("Error processing payment:", error);
        res.status(500).json({
            success: false,
            error: "Lỗi khi xử lý thanh toán"
        });
    }
});

app.get("/api/cudan/thong-tin", ensureAuthenticated, ensureCuDan, async (req, res) => {
    try {
        const token = jwt.sign({
            userId: req.session.userId,
            name: req.session.name,
            role: req.session.role,
            iat: Math.floor(Date.now() / 1000),
            exp: Math.floor(Date.now() / 1000) + (24 * 60 * 60)
        }, SECRET);

        const residentInfo = await getResidentProfile(req);
        const payments = await findResidentPayments(req);

        const formattedPayments = payments.map(payment => ({
            _id: payment._id,
            khoanThu: payment.khoanThu ? {
                _id: payment.khoanThu._id,
                tenKhoanThu: payment.khoanThu.tenKhoanThu,
                maKhoanThu: payment.khoanThu.maKhoanThu,
                loaiKhoanThu: payment.khoanThu.loaiKhoanThu,
                loaiKhoanThuText: payment.khoanThu.loaiKhoanThu === 0 ? 'Bắt buộc' : 'Tự nguyện'
            } : null,
            soTien: payment.soTien,
            soTienFormatted: payment.soTien.toLocaleString('vi-VN') + ' VNĐ',
            ngayNop: payment.ngayNop,
            ngayNopFormatted: new Date(payment.ngayNop).toLocaleDateString('vi-VN'),
            phuongThucThanhToan: payment.phuongThucThanhToan,
            phuongThucText: payment.phuongThucThanhToan === 'cash' ? 'Tiền mặt' : 
                           payment.phuongThucThanhToan === 'bank' ? 'Chuyển khoản' : 
                           payment.phuongThucThanhToan === 'qr' ? 'Quét mã QR' : payment.phuongThucThanhToan,
            trangThai: payment.trangThai,
            trangThaiText: payment.trangThai === 'on-time' ? 'Đúng hạn' : 
                          payment.trangThai === 'late' ? 'Trễ hạn' : 'Đóng một phần',
            nguoiThu: payment.nguoiThu
        }));

        const totalPayments = payments.length;
        const totalAmount = payments.reduce((sum, p) => sum + p.soTien, 0);
        const onTimePayments = payments.filter(p => p.trangThai === 'on-time').length;
        const latePayments = payments.filter(p => p.trangThai === 'late').length;
        
        const monthlyPayments = [];
        const today = new Date();
        
        for (let i = 5; i >= 0; i--) {
            const month = new Date(today.getFullYear(), today.getMonth() - i, 1);
            const nextMonth = new Date(today.getFullYear(), today.getMonth() - i + 1, 1);
            const monthLabel = `T${month.getMonth() + 1}/${month.getFullYear()}`;
            
            const monthPayments = payments.filter(payment => {
                const paymentDate = new Date(payment.ngayNop);
                return paymentDate >= month && paymentDate < nextMonth;
            });
            
            monthlyPayments.push({
                month: monthLabel,
                count: monthPayments.length,
                amount: monthPayments.reduce((sum, p) => sum + p.soTien, 0)
            });
        }

        res.json({
            success: true,
            timestamp: new Date().toISOString(),
            auth: {
                token: token,
                tokenType: "Bearer",
                expiresIn: 86400
            },
            data: {
                residentInfo: residentInfo,
                payments: formattedPayments,
                statistics: {
                    totalPayments: totalPayments,
                    totalAmount: totalAmount,
                    totalAmountFormatted: totalAmount.toLocaleString('vi-VN') + ' VNĐ',
                    onTimePayments: onTimePayments,
                    latePayments: latePayments,
                    onTimeRate: totalPayments > 0 ? ((onTimePayments / totalPayments) * 100).toFixed(1) : 0,
                    averagePayment: totalPayments > 0 ? Math.round(totalAmount / totalPayments) : 0
                },
                monthlyPayments: monthlyPayments
            }
        });
        
    } catch (error) {
        console.error("CuDan ThongTin API error:", error);
        res.status(500).json({
            success: false,
            error: "Error loading resident information"
        });
    }
});

app.post("/api/cudan/capnhat-thongtin", ensureAuthenticated, ensureCuDan, async (req, res) => {
    try {
        const residentProfile = await updateResidentProfile(req);
        
        const token = jwt.sign({
            userId: req.session.userId,
            name: req.session.name,
            role: req.session.role,
            iat: Math.floor(Date.now() / 1000),
            exp: Math.floor(Date.now() / 1000) + (24 * 60 * 60)
        }, SECRET);
        
        res.json({
            success: true,
            message: "Cập nhật thông tin cá nhân thành công!",
            token: token,
            data: {
                residentInfo: {
                    name: residentProfile.name,
                    apartment: residentProfile.apartment,
                    dateOfBirth: residentProfile.dateOfBirth,
                    phone: residentProfile.phone,
                    email: residentProfile.email,
                    idNumber: residentProfile.idNumber,
                    moveInDate: residentProfile.moveInDate,
                    updatedAt: residentProfile.updatedAt
                }
            }
        });
        
    } catch (error) {
        if (error.status) return res.status(error.status).json({ success: false, error: error.message });

        console.error("Error updating resident information:", error);
        res.status(500).json({
            success: false,
            error: "Lỗi khi cập nhật thông tin cá nhân"
        });
    }
});

app.get("/api/cudan/feedback", ensureAuthenticated, ensureCuDan, async (req, res) => {
    try {
        const token = jwt.sign({
            userId: req.session.userId,
            name: req.session.name,
            role: req.session.role,
            iat: Math.floor(Date.now() / 1000),
            exp: Math.floor(Date.now() / 1000) + (24 * 60 * 60)
        }, SECRET);

        const feedbackList = await findResidentFeedback(req);

        const formattedFeedback = feedbackList.map(feedback => ({
            _id: feedback._id,
            title: feedback.title,
            description: feedback.description,
            category: feedback.category,
            categoryText: (() => {
                switch(feedback.category) {
                    case 'maintenance': return 'Bảo trì, sửa chữa';
                    case 'security': return 'An ninh, an toàn';
                    case 'neighbor': return 'Vấn đề hàng xóm';
                    case 'facilities': return 'Tiện ích chung';
                    case 'payment': return 'Vấn đề thanh toán';
                    case 'other': return 'Khác';
                    default: return feedback.category;
                }
            })(),
            status: feedback.status,
            statusText: (() => {
                switch(feedback.status) {
                    case 'pending': return 'Chờ xử lý';
                    case 'in-progress': return 'Đang xử lý';
                    case 'resolved': return 'Đã giải quyết';
                    case 'rejected': return 'Từ chối';
                    default: return feedback.status;
                }
            })(),
            createdAt: feedback.createdAt,
            createdAtFormatted: new Date(feedback.createdAt).toLocaleDateString('vi-VN', {
                year: 'numeric',
                month: '2-digit',
                day: '2-digit',
                hour: '2-digit',
                minute: '2-digit'
            }),
            updatedAt: feedback.updatedAt,
            updatedAtFormatted: feedback.updatedAt ? new Date(feedback.updatedAt).toLocaleDateString('vi-VN', {
                year: 'numeric',
                month: '2-digit',
                day: '2-digit',
                hour: '2-digit',
                minute: '2-digit'
            }) : null,
            response: feedback.response ? {
                text: feedback.response.text,
                respondedBy: feedback.response.respondedBy,
                respondedAt: feedback.response.respondedAt,
                respondedAtFormatted: new Date(feedback.response.respondedAt).toLocaleDateString('vi-VN', {
                    year: 'numeric',
                    month: '2-digit',
                    day: '2-digit',
                    hour: '2-digit',
                    minute: '2-digit'
                })
            } : null,
            isRecentlyUpdated: (() => {
                if (!feedback.updatedAt) return false;
                const now = new Date();
                const updated = new Date(feedback.updatedAt);
                const diffHours = (now - updated) / (1000 * 60 * 60);
                return diffHours <= 24;
            })()
        }));

        const totalFeedback = feedbackList.length;
        const pendingCount = feedbackList.filter(f => f.status === 'pending').length;
        const inProgressCount = feedbackList.filter(f => f.status === 'in-progress').length;
        const resolvedCount = feedbackList.filter(f => f.status === 'resolved').length;
        const rejectedCount = feedbackList.filter(f => f.status === 'rejected').length;

        res.json({
            success: true,
            timestamp: new Date().toISOString(),
            auth: {
                token: token,
                tokenType: "Bearer",
                expiresIn: 86400
            },
            data: {
                feedbackList: formattedFeedback,
                statistics: {
                    totalFeedback: totalFeedback,
                    pendingCount: pendingCount,
                    inProgressCount: inProgressCount,
                    resolvedCount: resolvedCount,
                    rejectedCount: rejectedCount,
                    pendingRate: totalFeedback > 0 ? ((pendingCount / totalFeedback) * 100).toFixed(1) : 0,
                    resolvedRate: totalFeedback > 0 ? ((resolvedCount / totalFeedback) * 100).toFixed(1) : 0
                },
                userInfo: {
                    name: req.session.name,
                    apartment: req.residentApartment
                }
            }
        });
        
    } catch (error) {
        console.error("CuDan Feedback API error:", error);
        res.status(500).json({
            success: false,
            error: "Error loading feedback data"
        });
    }
});

app.post("/api/cudan/feedback/submit", ensureAuthenticated, ensureCuDan, async (req, res) => {
    try {
        const newFeedback = await submitResidentFeedback(req);
        
        const token = jwt.sign({
            userId: req.session.userId,
            name: req.session.name,
            role: req.session.role,
            iat: Math.floor(Date.now() / 1000),
            exp: Math.floor(Date.now() / 1000) + (24 * 60 * 60)
        }, SECRET);
        
        res.json({
            success: true,
            message: "Phản ánh của bạn đã được gửi thành công và sẽ được xử lý trong thời gian sớm nhất.",
            token: token,
            data: {
                feedback: {
                    _id: newFeedback._id,
                    title: newFeedback.title,
                    description: newFeedback.description,
                    category: newFeedback.category,
                    status: newFeedback.status,
                    createdAt: newFeedback.createdAt,
                    createdAtFormatted: new Date(newFeedback.createdAt).toLocaleDateString('vi-VN', {
                        year: 'numeric',
                        month: '2-digit',
                        day: '2-digit',
                        hour: '2-digit',
                        minute: '2-digit'
                    })
                }
            }
        });
        
    } catch (error) {
        if (error.status) return res.status(error.status).json({ success: false, error: error.message });

        console.error("Error submitting feedback:", error);
        res.status(500).json({
            success: false,
            error: "Lỗi khi gửi phản ánh"
        });
    }
});

// ================================
// API TỔ PHÓ (TOPHO) với TOKEN  
// ================================

// API lấy thống kê dashboard tổ phó (tương tự tổ trưởng nhưng quyền hạn hạn chế hơn)
app.get("/api/topho/dashboard", ensureAuthenticated, ensureToPho, async (req, res) => {
    try {
        console.log("API ToPho Dashboard request from user:", req.session.name);

        const token = jwt.sign({
            userId: req.session.userId,
            name: req.session.name,
            role: req.session.role,
            sessionId: req.sessionID,
            iat: Math.floor(Date.now() / 1000),
            exp: Math.floor(Date.now() / 1000) + (24 * 60 * 60)
        }, SECRET);

        // Lấy số liệu thống kê cơ bản
        const totalHoKhau = await HoKhauCollection.countDocuments();
        const totalNhanKhau = await NhanKhauCollection.countDocuments();
        const totalTamTru = await TamTruCollection.countDocuments();
        const totalTamVang = await TamVangCollection.countDocuments();
        
        // Thống kê giới tính
        const maleCount = await NhanKhauCollection.countDocuments({ gioiTinh: 'Nam' });
        const femaleCount = await NhanKhauCollection.countDocuments({ gioiTinh: 'Nữ' });
        
        // Lấy dữ liệu biến đổi nhân khẩu gần đây (chỉ đọc, không được tạo/sửa/xóa)
        const recentChanges = await BienDoiNhanKhauCollection.find()
            .sort({ ngayThayDoi: -1 })
            .limit(5)
            .populate('nhanKhau')
            .populate('hoKhau');

        // Lấy danh sách căn hộ (tổ phó có thể xem thông tin căn hộ)
        const apartments = await ApartmentCollection.find().sort({ number: 1 });

        res.json({
            success: true,
            timestamp: new Date().toISOString(),
            auth: {
                token: token,
                tokenType: "Bearer",
                expiresIn: 86400,
                user: {
                    id: req.session.userId,
                    name: req.session.name,
                    role: req.session.role
                }
            },
            data: {
                statistics: {
                    totalHoKhau,
                    totalNhanKhau,
                    totalTamTru,
                    totalTamVang,
                    maleCount,
                    femaleCount,
                    malePercentage: totalNhanKhau > 0 ? ((maleCount / totalNhanKhau) * 100).toFixed(1) : 0,
                    femalePercentage: totalNhanKhau > 0 ? ((femaleCount / totalNhanKhau) * 100).toFixed(1) : 0,
                    totalApartments: apartments.length,
                    occupiedApartments: apartments.filter(apt => apt.isOccupied).length,
                    availableApartments: apartments.filter(apt => !apt.isOccupied).length
                },
                recentChanges: recentChanges.map(change => ({
                    _id: change._id,
                    loaiThayDoi: change.loaiThayDoi,
                    noiDung: change.noiDung,
                    ngayThayDoi: change.ngayThayDoi,
                    nguoiThucHien: change.nguoiThucHien
                })),
                apartments: apartments.map(apt => ({
                    _id: apt._id,
                    number: apt.number,
                    floor: apt.floor,
                    block: apt.block,
                    type: apt.type,
                    area: apt.area,
                    isOccupied: apt.isOccupied,
                    status: apt.status,
                    handoverDate: apt.handoverDate
                })),
                permissions: {
                    canCreate: false,  // Tổ phó không được tạo mới
                    canEdit: false,    // Tổ phó không được chỉnh sửa
                    canDelete: false,  // Tổ phó không được xóa
                    canView: true      // Tổ phó chỉ được xem
                }
            }
        });
        
    } catch (error) {
        console.error("ToPho Dashboard API error:", error);
        res.status(500).json({
            success: false,
            error: "Error loading dashboard data",
            message: error.message
        });
    }
});

// API lấy thống kê dân cư cho tổ phó (chỉ xem, không chỉnh sửa)
app.get("/api/topho/thongke", ensureAuthenticated, ensureToPho, async (req, res) => {
    try {
        const token = jwt.sign({
            userId: req.session.userId,
            name: req.session.name,
            role: req.session.role,
            iat: Math.floor(Date.now() / 1000),
            exp: Math.floor(Date.now() / 1000) + (24 * 60 * 60)
        }, SECRET);

        // Thống kê tổng số (tương tự tổ trưởng)
        const totalHoKhau = await HoKhauCollection.countDocuments();
        const totalNhanKhau = await NhanKhauCollection.countDocuments();
        const totalTamTru = await TamTruCollection.countDocuments({ trangThai: 'Đã duyệt' });
        const totalTamVang = await TamVangCollection.countDocuments({ trangThai: 'Đã duyệt' });
        
        // Thống kê giới tính
        const maleCount = await NhanKhauCollection.countDocuments({ gioiTinh: 'Nam' });
        const femaleCount = await NhanKhauCollection.countDocuments({ gioiTinh: 'Nữ' });
        
        // Thống kê theo độ tuổi
        const currentYear = new Date().getFullYear();
        const under18Count = await NhanKhauCollection.countDocuments({
            ngaySinh: { $gt: new Date(`${currentYear-18}-01-01`) }
        });
        const adult18to60Count = await NhanKhauCollection.countDocuments({
            ngaySinh: { 
                $lte: new Date(`${currentYear-18}-01-01`),
                $gt: new Date(`${currentYear-60}-01-01`)
            }
        });
        const over60Count = await NhanKhauCollection.countDocuments({
            ngaySinh: { $lte: new Date(`${currentYear-60}-01-01`) }
        });
        
        // Biến động nhân khẩu theo tháng
        const monthlyStats = [];
        const today = new Date();
        
        for (let i = 5; i >= 0; i--) {
            const month = new Date(today.getFullYear(), today.getMonth() - i, 1);
            const nextMonth = new Date(today.getFullYear(), today.getMonth() - i + 1, 1);
            const monthLabel = `T${month.getMonth()+1}/${month.getFullYear()}`;
            
            const changes = await BienDoiNhanKhauCollection.countDocuments({
                ngayThayDoi: {
                    $gte: month,
                    $lt: nextMonth
                }
            });
            
            monthlyStats.push({
                month: monthLabel,
                changes: changes
            });
        }

        res.json({
            success: true,
            timestamp: new Date().toISOString(),
            auth: {
                token: token,
                tokenType: "Bearer",
                expiresIn: 86400
            },
            data: {
                overview: {
                    totalHoKhau,
                    totalNhanKhau,
                    totalTamTru,
                    totalTamVang
                },
                demographics: {
                    maleCount,
                    femaleCount,
                    malePercentage: totalNhanKhau > 0 ? ((maleCount / totalNhanKhau) * 100).toFixed(1) : 0,
                    femalePercentage: totalNhanKhau > 0 ? ((femaleCount / totalNhanKhau) * 100).toFixed(1) : 0,
                    under18Count,
                    adult18to60Count,
                    over60Count,
                    under18Percentage: totalNhanKhau > 0 ? ((under18Count / totalNhanKhau) * 100).toFixed(1) : 0,
                    adult18to60Percentage: totalNhanKhau > 0 ? ((adult18to60Count / totalNhanKhau) * 100).toFixed(1) : 0,
                    over60Percentage: totalNhanKhau > 0 ? ((over60Count / totalNhanKhau) * 100).toFixed(1) : 0
                },
                monthlyStats: monthlyStats,
                charts: {
                    genderChart: [
                        { name: 'Nam', value: maleCount, color: '#007bff' },
                        { name: 'Nữ', value: femaleCount, color: '#e83e8c' }
                    ],
                    ageChart: [
                        { name: 'Dưới 18 tuổi', value: under18Count, color: '#28a745' },
                        { name: '18-60 tuổi', value: adult18to60Count, color: '#ffc107' },
                        { name: 'Trên 60 tuổi', value: over60Count, color: '#dc3545' }
                    ],
                    monthlyChart: monthlyStats
                },
                permissions: {
                    canCreate: false,
                    canEdit: false,
                    canDelete: false,
                    canView: true,
                    note: "Tổ phó chỉ có quyền xem thống kê, không thể thực hiện thay đổi"
                }
            }
        });
        
    } catch (error) {
        console.error("ThongKe ToPho API error:", error);
        res.status(500).json({
            success: false,
            error: "Error generating statistics"
        });
    }
});

// API lấy danh sách hộ khẩu và nhân khẩu cho tổ phó (chỉ xem)
app.get("/api/topho/hokhau-nhankhau", ensureAuthenticated, ensureToPho, async (req, res) => {
    try {
        const token = jwt.sign({
            userId: req.session.userId,
            name: req.session.name,
            role: req.session.role,
            iat: Math.floor(Date.now() / 1000),
            exp: Math.floor(Date.now() / 1000) + (24 * 60 * 60)
        }, SECRET);

        // Lấy danh sách hộ khẩu (chỉ xem)
        const hokhauList = await HoKhauCollection.find().sort({ soHoKhau: 1 });
        const hokhauWithMembers = [];
        
        for (const hokhau of hokhauList) {
            const memberCount = await NhanKhauCollection.countDocuments({ hoKhau: hokhau._id });
            const members = await NhanKhauCollection.find({ hoKhau: hokhau._id }).sort({ quanHeVoiChuHo: 1 });
            
            hokhauWithMembers.push({
                _id: hokhau._id,
                soHoKhau: hokhau.soHoKhau,
                hoTenChuHo: hokhau.hoTenChuHo,
                diaChi: hokhau.diaChi,
                ngayLamHoKhau: hokhau.ngayLamHoKhau,
                memberCount,
                members: members.map(member => ({
                    _id: member._id,
                    hoTen: member.hoTen,
                    gioiTinh: member.gioiTinh,
                    ngaySinh: member.ngaySinh,
                    quanHeVoiChuHo: member.quanHeVoiChuHo,
                    cccd: member.cccd,
                    ngheNghiep: member.ngheNghiep
                }))
            });
        }
        
        // Lấy tất cả nhân khẩu
        const nhankhauList = await NhanKhauCollection.find()
            .populate('hoKhau')
            .sort({ hoTen: 1 });

        res.json({
            success: true,
            timestamp: new Date().toISOString(),
            auth: {
                token: token,
                tokenType: "Bearer",
                expiresIn: 86400
            },
            data: {
                hokhauList: hokhauWithMembers,
                nhankhauList: nhankhauList.map(nk => ({
                    _id: nk._id,
                    hoTen: nk.hoTen,
                    gioiTinh: nk.gioiTinh,
                    ngaySinh: nk.ngaySinh,
                    cccd: nk.cccd,
                    ngheNghiep: nk.ngheNghiep,
                    quanHeVoiChuHo: nk.quanHeVoiChuHo,
                    hoKhau: nk.hoKhau ? {
                        soHoKhau: nk.hoKhau.soHoKhau,
                        hoTenChuHo: nk.hoKhau.hoTenChuHo
                    } : null
                })),
                statistics: {
                    totalHoKhau: hokhauList.length,
                    totalNhanKhau: nhankhauList.length
                },
                permissions: {
                    canCreate: false,
                    canEdit: false,
                    canDelete: false,
                    canView: true,
                    note: "Tổ phó chỉ có quyền xem danh sách, không thể thực hiện thay đổi"
                }
            }
        });
        
    } catch (error) {
        console.error("ToPho HoKhau-NhanKhau API error:", error);
        res.status(500).json({
            success: false,
            error: "Error loading household data"
        });
    }
});
app.get("/topho/thongke", ensureAuthenticated, ensureToPho, async (req, res) => {
    try {
        // Thống kê tổng số
        const totalHoKhau = await HoKhauCollection.countDocuments();
        const totalNhanKhau = await NhanKhauCollection.countDocuments();
        const totalTamTru = await TamTruCollection.countDocuments({ trangThai: 'Đã duyệt' });
        const totalTamVang = await TamVangCollection.countDocuments({ trangThai: 'Đã duyệt' });
        
        // Thống kê giới tính
        const maleCount = await NhanKhauCollection.countDocuments({ gioiTinh: 'Nam' });
        const femaleCount = await NhanKhauCollection.countDocuments({ gioiTinh: 'Nữ' });
        
        // Thống kê theo độ tuổi
        const currentYear = new Date().getFullYear();
        
        // Dưới 18 tuổi
        const under18Count = await NhanKhauCollection.countDocuments({
            ngaySinh: { $gt: new Date(`${currentYear-18}-01-01`) }
        });
        
        // Từ 18 đến 60 tuổi
        const adult18to60Count = await NhanKhauCollection.countDocuments({
            ngaySinh: { 
                $lte: new Date(`${currentYear-18}-01-01`),
                $gt: new Date(`${currentYear-60}-01-01`)
            }
        });
        
        // Trên 60 tuổi
        const over60Count = await NhanKhauCollection.countDocuments({
            ngaySinh: { $lte: new Date(`${currentYear-60}-01-01`) }
        });
        
        // Biến động nhân khẩu theo tháng
        const monthLabels = [];
        const populationChanges = [];
        
        // Tính toán cho 6 tháng gần nhất
        for (let i = 5; i >= 0; i--) {
            const date = new Date();
            date.setMonth(date.getMonth() - i);
            
            const monthYear = `${date.getMonth()+1}/${date.getFullYear()}`;
            monthLabels.push(monthYear);
            
            const startOfMonth = new Date(date.getFullYear(), date.getMonth(), 1);
            const endOfMonth = new Date(date.getFullYear(), date.getMonth() + 1, 0);
            
            const changes = await BienDoiNhanKhauCollection.countDocuments({
                ngayThayDoi: {
                    $gte: startOfMonth,
                    $lte: endOfMonth
                }
            });
            
            populationChanges.push(changes);
        }
        
        res.render("thongke-topho", {
            totalHoKhau,
            totalNhanKhau,
            totalTamTru,
            totalTamVang,
            maleCount,
            femaleCount,
            under18Count,
            adult18to60Count,
            over60Count,
            monthLabels,
            populationChanges
        });
    } catch (error) {
        console.error("Error generating statistics:", error);
        res.status(500).send("Error generating statistics: " + error.message);
    }
});
// Thêm các template mẫu cho trang chi tiết nếu cần
app.get("/toquan/tamtru/:id", ensureAuthenticated, ensureToQuan, async (req, res) => {
    try {
        const tamTru = await TamTruCollection.findById(req.params.id).populate('nhanKhau');
        
        if (!tamTru) {
            return res.status(404).send("Không tìm thấy thông tin tạm trú");
        }
        
        // Nếu chưa có template chi tiết, redirect lại trang chính
        res.redirect("/toquan/tamtrutamvang");
    } catch (error) {
        console.error("Error viewing tamtru:", error);
        res.status(500).send("Error viewing data: " + error.message);
    }
});

app.get("/toquan/tamvang/:id", ensureAuthenticated, ensureToQuan, async (req, res) => {
    try {
        const tamVang = await TamVangCollection.findById(req.params.id).populate('nhanKhau');
        
        if (!tamVang) {
            return res.status(404).send("Không tìm thấy thông tin tạm vắng");
        }
        
        // Nếu chưa có template chi tiết, redirect lại trang chính
        res.redirect("/toquan/tamtrutamvang");
    } catch (error) {
        console.error("Error viewing tamvang:", error);
        res.status(500).send("Error viewing data: " + error.message);
    }
});
app.get("/topho/dashboard", ensureAuthenticated, ensureToPho, async (req, res) => {
    try {
        // Lấy số liệu thống kê từ database
        const totalHoKhau = await HoKhauCollection.countDocuments();
        const totalNhanKhau = await NhanKhauCollection.countDocuments();
        const totalTamTru = await TamTruCollection.countDocuments();
        const totalTamVang = await TamVangCollection.countDocuments();
        
        // Thống kê giới tính
        const maleCount = await NhanKhauCollection.countDocuments({ gioiTinh: 'Nam' });
        const femaleCount = await NhanKhauCollection.countDocuments({ gioiTinh: 'Nữ' });
        
        // Lấy dữ liệu biến đổi nhân khẩu gần đây
        const recentChanges = await BienDoiNhanKhauCollection.find()
            .sort({ ngayThayDoi: -1 })
            .limit(5)
            .populate('nhanKhau')
            .populate('hoKhau');
        
        // Truy vấn danh sách căn hộ
        const apartments = await ApartmentCollection.find(); // Thay thế `ApartmentCollection` bằng tên chính xác của collection

        res.render("topho-dashboard", {
            totalHoKhau,
            totalNhanKhau,
            totalTamTru,
            totalTamVang,
            maleCount,
            femaleCount,
            recentChanges,
            apartments // Thêm `apartments` vào dữ liệu được truyền vào view
        });
    } catch (error) {
        console.error("Dashboard error:", error);
        res.status(500).send("Error loading dashboard: " + error.message);
    }
});

app.get("/cudan/dashboard", ensureAuthenticated, ensureCuDan, async (req, res) => {
    try {
        const residentInfo = { name: req.session.name, apartment: req.residentApartment };
        const { fees: allFees, payments: paidFees, unpaidFees: unpaidFeesList }
            = await loadResidentFeeActivity(req, { hanThanhToan: -1 });

        const upcomingFees = unpaidFeesList.map(fee => ({
            id: fee._id,
            name: fee.tenKhoanThu,
            amount: fee.soTien,
            dueDate: fee.hanThanhToan
        }));
        
        const recentPayments = paidFees.map(payment => ({
            id: payment._id,
            name: payment.khoanThu ? payment.khoanThu.tenKhoanThu : 'Không xác định',
            amount: payment.soTien,
            paymentDate: payment.ngayNop,
            status: payment.trangThai
        }));
        
        const totalFees = allFees.length; 
        const paidFeesCount = paidFees.length;
        const unpaidFeesCount = unpaidFeesList.length;
        
        res.render("cudan-dashboard", {
            user: {
                name: req.session.name,
                role: req.session.role,
                id: req.session.userId,
                apartment: req.residentApartment
            },
            residentInfo,
            totalFees,
            paidFees: paidFeesCount,
            unpaidFees: unpaidFeesCount,
            upcomingFees,
            recentPayments
        });
    } catch (error) {
        console.error("Dashboard error:", error);
        res.status(500).send("Error loading dashboard: " + error.message);
    }
});

async function renderResidentPaymentForm(req, res, error) {
    try {
        const { unpaidFees } = await loadResidentFeeActivity(req, { ngayTao: -1 });
        return res.render("cudan-khoan-thu", {
            error,
            khoanThuList: unpaidFees,
            user: {
                name: req.session.name,
                role: req.session.role,
                id: req.session.userId,
                apartment: req.residentApartment
            }
        });
    } catch (loadError) {
        console.error("Error loading thu phí form:", loadError);
        return res.status(500).send("Error loading thu phí form");
    }
}

app.get("/cudan/khoan-thu", ensureAuthenticated, ensureCuDan, (req, res) => {
    return renderResidentPaymentForm(req, res);
});

app.post("/cudan/khoan-thu/thanh-toan", ensureAuthenticated, ensureCuDan, async (req, res) => {
    try {
        const { fee } = await recordResidentPayment(req);
        req.session.paymentSuccess = "Thanh toán khoản phí " + fee.tenKhoanThu + " thành công!";
        return res.redirect("/cudan/thong-tin");
    } catch (error) {
        if (!error.status) console.error("Error processing payment:", error);
        return renderResidentPaymentForm(req, res, error.status ? error.message : "Lỗi khi xử lý thanh toán.");
    }
});

app.post("/cudan/capnhat-thongtin", ensureAuthenticated, ensureCuDan, async (req, res) => {
    try {
        await updateResidentProfile(req);
        req.session.profileUpdateSuccess = "Cập nhật thông tin cá nhân thành công!";
        
        res.redirect("/cudan/thong-tin");
    } catch (error) {
        console.error("Error updating resident information:", error);
        req.session.profileUpdateError = "Lỗi khi cập nhật thông tin: " + error.message;
        res.redirect("/cudan/thong-tin");
    }
});

app.get("/cudan/thong-tin", ensureAuthenticated, ensureCuDan, async (req, res) => {
    try {
        const residentInfo = await getResidentProfile(req);
        const payments = await findResidentPayments(req);

        const success = req.session.paymentSuccess;
        req.session.paymentSuccess = null;

        const profileUpdateSuccess = req.session.profileUpdateSuccess;
        req.session.profileUpdateSuccess = null;

        const profileUpdateError = req.session.profileUpdateError;
        req.session.profileUpdateError = null;
        
        res.render("cudan-thong-tin", { 
            residentInfo,
            linkedResident: Boolean(req.resident),
            payments,
            success,
            profileUpdateSuccess,
            profileUpdateError,
            user: {
                name: req.session.name,
                role: req.session.role,
                id: req.session.userId
            }
        });
    } catch (error) {
        console.error("Error loading resident information:", error);
        res.status(500).send("Error loading resident information: " + error.message);
    }
});
async function renderResidentFeedback(req, res, notice = {}) {
    try {
        const feedbackList = await findResidentFeedback(req);
        return res.render("cudan-feedback", {
            ...notice,
            feedbackList,
            residentName: req.session.name,
            apartment: req.residentApartment,
            userName: req.session.name
        });
    } catch (error) {
        console.error("Error loading feedback:", error);
        return res.status(500).send("Error loading feedback");
    }
}

app.get("/cudan/feedback", ensureAuthenticated, ensureCuDan, (req, res) => {
    return renderResidentFeedback(req, res);
});

app.post("/cudan/feedback/submit", ensureAuthenticated, ensureCuDan, async (req, res) => {
    try {
        await submitResidentFeedback(req);
        return renderResidentFeedback(req, res, {
            success: "Phản ánh của bạn đã được gửi thành công và sẽ được xử lý trong thời gian sớm nhất."
        });
    } catch (error) {
        if (error.status) return renderResidentFeedback(req, res, { error: error.message });

        console.error("Error submitting feedback:", error);
        return res.status(500).send("Error submitting feedback");
    }
});

app.get("/toquan/bao-cao", ensureAuthenticated, ensureToQuan, async (req, res) => {
    try {
        const page = parseInt(req.query.page) || 1;
        const limit = 20; // Items per page
        const skip = (page - 1) * limit;
        
        // Count by status for statistics
        const pendingCount = await FeedbackCollection.countDocuments({ status: 'pending' });
        const inProgressCount = await FeedbackCollection.countDocuments({ status: 'in-progress' });
        const resolvedCount = await FeedbackCollection.countDocuments({ status: 'resolved' });
        const rejectedCount = await FeedbackCollection.countDocuments({ status: 'rejected' });
        
        // Get total count for pagination
        const totalCount = await FeedbackCollection.countDocuments();
        const totalPages = Math.ceil(totalCount / limit);
        
        // Get feedback list with pagination
        const feedbackList = await FeedbackCollection.find()
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(limit);
        
        // Get session messages
        const feedbackSuccess = req.session.feedbackSuccess;
        const feedbackError = req.session.feedbackError;
        
        // Clear session messages after getting them
        delete req.session.feedbackSuccess;
        delete req.session.feedbackError;
        
        res.render("toquan-bao-cao", {
            feedbackList,
            pendingCount,
            inProgressCount,
            resolvedCount,
            rejectedCount,
            currentPage: page,
            totalPages,
            feedbackSuccess,
            feedbackError
        });
    } catch (error) {
        console.error("Error loading feedback management:", error);
        res.status(500).send("Error loading feedback management: " + error.message);
    }
});

// Cập nhật route POST /toquan/bao-cao/respond
app.post("/toquan/bao-cao/respond", ensureAuthenticated, ensureToQuan, async (req, res) => {
    try {
        const { feedbackId, status, responseText } = req.body;
        
        console.log("Received feedback response:", { feedbackId, status, responseText });
        
        // Validate required fields
        if (!feedbackId || !status) {
            console.log("Missing required fields");
            req.session.feedbackError = "Thiếu thông tin bắt buộc";
            return res.redirect("/toquan/bao-cao");
        }
        
        // Update feedback
        const feedback = await FeedbackCollection.findById(feedbackId);
        
        if (!feedback) {
            console.log("Feedback not found:", feedbackId);
            req.session.feedbackError = "Phản ánh không tồn tại";
            return res.redirect("/toquan/bao-cao");
        }
        
        feedback.status = status;
        
        // Add response if provided
        if (responseText && responseText.trim() !== '') {
            feedback.response = {
                text: responseText,
                respondedBy: req.session.name,
                respondedAt: new Date()
            };
        }
        
        feedback.updatedAt = new Date();
        
        await feedback.save();
        
        console.log("Feedback updated successfully:", feedback._id);
        
        // Set success message
        req.session.feedbackSuccess = "Phản hồi đã được gửi thành công! Cư dân sẽ nhận được thông báo về cập nhật này.";
        res.redirect("/toquan/bao-cao");
    } catch (error) {
        console.error("Error responding to feedback:", error);
        req.session.feedbackError = "Lỗi khi gửi phản hồi: " + error.message;
        res.redirect("/toquan/bao-cao");
    }
});

// Route AJAX để cập nhật trạng thái nhanh
app.post("/toquan/bao-cao/:id/update-status", ensureAuthenticated, ensureToQuan, async (req, res) => {
    try {
        const { status } = req.body;
        const feedbackId = req.params.id;
        
        if (!status) {
            return res.status(400).json({ error: "Trạng thái không được để trống" });
        }
        
        const feedback = await FeedbackCollection.findById(feedbackId);
        
        if (!feedback) {
            return res.status(404).json({ error: "Phản ánh không tồn tại" });
        }
        
        const oldStatus = feedback.status;
        feedback.status = status;
        feedback.updatedAt = new Date();
        
        // Add a simple response message when status is updated
        let statusMessage = "";
        switch(status) {
            case 'in-progress':
                statusMessage = "Phản ánh của bạn đang được xử lý.";
                break;
            case 'resolved':
                statusMessage = "Phản ánh của bạn đã được giải quyết.";
                break;
            case 'rejected':
                statusMessage = "Phản ánh của bạn đã bị từ chối.";
                break;
            default:
                statusMessage = "Trạng thái phản ánh đã được cập nhật.";
        }
        
        if (!feedback.response || !feedback.response.text) {
            feedback.response = {
                text: statusMessage,
                respondedBy: req.session.name,
                respondedAt: new Date()
            };
        }
        
        await feedback.save();
        
        console.log(`Status updated from ${oldStatus} to ${status} for feedback ${feedbackId}`);
        
        res.json({ 
            success: true, 
            message: "Cập nhật trạng thái thành công",
            oldStatus,
            newStatus: status
        });
    } catch (error) {
        console.error("Error updating feedback status:", error);
        res.status(500).json({ error: "Lỗi khi cập nhật trạng thái: " + error.message });
    }
});

app.get("/print-receipt/:id", ensureAuthenticated, ensureAdmin, async (req, res) => {
    try {
        const paymentId = req.params.id;
        console.log("Generating receipt for payment ID:", paymentId);
        
        // Tìm thông tin thanh toán
        const payment = await NopTienCollection.findById(paymentId).populate('khoanThu');
        
        if (!payment) {
            return res.status(404).send("Không tìm thấy thông tin thanh toán");
        }

        console.log("Payment found, creating PDF...");

        // Tạo PDF document
        const doc = new PDFDocument({ margin: 50 });
        
        // Set response headers
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', 'inline; filename="bien-lai-' + payment._id + '.pdf"');
        
        // Pipe PDF to response
        doc.pipe(res);
        
        // Header
        doc.fontSize(20).text('CHUNG CƯ BLUE MOON', { align: 'center' });
        doc.fontSize(12).text('123 Đường ABC, Quận XYZ, Thành phố Hà Nội', { align: 'center' });
        doc.fontSize(12).text('Điện thoại: (024) 1234-5678', { align: 'center' });
        
        doc.moveDown(2);
        doc.fontSize(18).text('BIÊN LAI THU TIỀN', { align: 'center' });
        doc.fontSize(12).text(`Số: ${payment._id.toString().slice(-8).toUpperCase()}`, { align: 'center' });
        
        doc.moveDown(2);
        
        // Vẽ border
        doc.rect(50, 50, doc.page.width - 100, doc.page.height - 100).stroke();
        
        // Content
        const leftColumn = 80;
        const rightColumn = 250;
        let yPosition = 200;
        
        doc.fontSize(12);
        
        // Thông tin thanh toán
        doc.text('Họ và tên người nộp:', leftColumn, yPosition);
        doc.text(payment.tenNguoiNop, rightColumn, yPosition);
        
        yPosition += 25;
        doc.text('Căn hộ:', leftColumn, yPosition);
        doc.text(payment.canHo || 'N/A', rightColumn, yPosition);
        
        yPosition += 25;
        doc.text('Nội dung thu:', leftColumn, yPosition);
        doc.text(payment.khoanThu ? payment.khoanThu.tenKhoanThu : 'N/A', rightColumn, yPosition);
        
        yPosition += 25;
        doc.text('Ngày nộp:', leftColumn, yPosition);
        doc.text(new Date(payment.ngayNop).toLocaleDateString('vi-VN'), rightColumn, yPosition);
        
        yPosition += 25;
        doc.text('Phương thức:', leftColumn, yPosition);
        doc.text(getPaymentMethodText(payment.phuongThucThanhToan), rightColumn, yPosition);
        
        yPosition += 25;
        doc.text('Người thu:', leftColumn, yPosition);
        doc.text(payment.nguoiThu, rightColumn, yPosition);
        
        // Số tiền (trong khung)
        yPosition += 50;
        doc.rect(80, yPosition, 400, 60).stroke();
        
        doc.fontSize(16).text('Số tiền:', 100, yPosition + 15);
        doc.fontSize(18).text(`${payment.soTien.toLocaleString('vi-VN')} VNĐ`, 200, yPosition + 15, { 
            width: 250, 
            align: 'right' 
        });
        
        doc.fontSize(12).text(`Bằng chữ: ${numberToWords(payment.soTien)} đồng`, 100, yPosition + 35, { 
            width: 350,
            align: 'center'
        });
        
        // Chữ ký
        yPosition += 120;
        doc.fontSize(12);
        doc.text('NGƯỜI NỘP TIỀN', 120, yPosition, { align: 'center', width: 150 });
        doc.text('NGƯỜI THU TIỀN', 350, yPosition, { align: 'center', width: 150 });
        
        yPosition += 60;
        doc.text('(Ký, ghi rõ họ tên)', 120, yPosition, { align: 'center', width: 150 });
        doc.text('(Ký, ghi rõ họ tên)', 350, yPosition, { align: 'center', width: 150 });
        
        yPosition += 40;
        doc.text(payment.tenNguoiNop, 120, yPosition, { align: 'center', width: 150 });
        doc.text(payment.nguoiThu, 350, yPosition, { align: 'center', width: 150 });
        
        // Footer
        yPosition += 60;
        doc.fontSize(10).text('Biên lai này được tạo tự động bởi hệ thống', 0, yPosition, { 
            align: 'center',
            width: doc.page.width
        });
        doc.text(`Ngày in: ${new Date().toLocaleString('vi-VN')}`, 0, yPosition + 15, { 
            align: 'center',
            width: doc.page.width
        });
        
        // Finalize PDF
        doc.end();
        
        console.log("PDF generated successfully with PDFKit");
        
    } catch (error) {
        console.error("Error generating receipt:", error);
        if (!res.headersSent) {
            res.status(500).json({
                error: "Lỗi khi tạo biên lai",
                message: error.message
            });
        }
    }
});

// Hoặc version đơn giản hơn nữa - chỉ trả về HTML để in
app.get("/print-receipt-html/:id", ensureAuthenticated, ensureAdmin, async (req, res) => {
    try {
        const paymentId = req.params.id;
        const payment = await NopTienCollection.findById(paymentId).populate('khoanThu');
        
        if (!payment) {
            return res.status(404).send("Không tìm thấy thông tin thanh toán");
        }

        const receiptHTML = `
        <!DOCTYPE html>
        <html lang="vi">
        <head>
            <meta charset="UTF-8">
            <title>Biên lai thu tiền</title>
            <style>
                body { 
                    font-family: Arial, sans-serif; 
                    margin: 20px; 
                    line-height: 1.6;
                }
                .receipt { 
                    max-width: 800px; 
                    margin: 0 auto; 
                    border: 2px solid #333;
                    padding: 30px;
                }
                .header { 
                    text-align: center; 
                    margin-bottom: 30px; 
                    border-bottom: 2px solid #333;
                    padding-bottom: 20px;
                }
                .company-name { 
                    font-size: 24px; 
                    font-weight: bold; 
                    margin-bottom: 10px;
                }
                .info-row { 
                    display: flex; 
                    margin: 15px 0; 
                    border-bottom: 1px dotted #ccc;
                    padding-bottom: 5px;
                }
                .info-label { 
                    width: 200px; 
                    font-weight: bold; 
                }
                .amount-box { 
                    border: 3px solid #333; 
                    padding: 20px; 
                    text-align: center; 
                    margin: 30px 0;
                    background-color: #f9f9f9;
                }
                .amount { 
                    font-size: 24px; 
                    font-weight: bold; 
                    margin-bottom: 10px;
                }
                .signatures { 
                    display: flex; 
                    justify-content: space-between; 
                    margin-top: 50px;
                }
                .signature { 
                    text-align: center; 
                    width: 200px;
                }
                .signature-line {
                    border-top: 1px solid #333;
                    margin-top: 60px;
                    padding-top: 10px;
                }
                @media print {
                    body { margin: 0; }
                    .no-print { display: none; }
                }
            </style>
        </head>
        <body>
            <div class="receipt">
                <div class="header">
                    <div class="company-name">CHUNG CƯ BLUE MOON</div>
                    <div>Mộ Lao, Hà Đông, Hà Nội</div>
                    <div>Điện thoại: 0982495562</div>
                    <h2>BIÊN LAI THU TIỀN</h2>
                    <div>Số: ${payment._id.toString().slice(-8).toUpperCase()}</div>
                </div>
                
                <div class="content">
                    <div class="info-row">
                        <div class="info-label">Họ và tên người nộp:</div>
                        <div>${payment.tenNguoiNop}</div>
                    </div>
                    
                    <div class="info-row">
                        <div class="info-label">Căn hộ:</div>
                        <div>${payment.canHo || 'N/A'}</div>
                    </div>
                    
                    <div class="info-row">
                        <div class="info-label">Nội dung thu:</div>
                        <div>${payment.khoanThu ? payment.khoanThu.tenKhoanThu : 'N/A'}</div>
                    </div>
                    
                    <div class="info-row">
                        <div class="info-label">Ngày nộp:</div>
                        <div>${new Date(payment.ngayNop).toLocaleDateString('vi-VN')}</div>
                    </div>
                    
                    <div class="info-row">
                        <div class="info-label">Phương thức thanh toán:</div>
                        <div>${getPaymentMethodText(payment.phuongThucThanhToan)}</div>
                    </div>
                    
                    <div class="info-row">
                        <div class="info-label">Người thu:</div>
                        <div>${payment.nguoiThu}</div>
                    </div>
                    
                    <div class="amount-box">
                        <div class="amount">Số tiền: ${payment.soTien.toLocaleString('vi-VN')} VNĐ</div>
                        <div>Bằng chữ: ${numberToWords(payment.soTien)} đồng</div>
                    </div>
                    
                    <div class="signatures">
                        <div class="signature">
                            <div><strong>NGƯỜI NỘP TIỀN</strong></div>
                            <div class="signature-line">${payment.tenNguoiNop}</div>
                        </div>
                        <div class="signature">
                            <div><strong>NGƯỜI THU TIỀN</strong></div>
                            <div class="signature-line">${payment.nguoiThu}</div>
                        </div>
                    </div>
                </div>
                
                <div style="text-align: center; margin-top: 30px; font-size: 12px; color: #666;">
                    <div>Biên lai này được tạo tự động bởi hệ thống quản lý chung cư Blue Moon</div>
                    <div>Ngày in: ${new Date().toLocaleString('vi-VN')}</div>
                </div>
            </div>
            
            <div class="no-print" style="text-align: center; margin-top: 20px;">
                <button onclick="window.print()" style="padding: 10px 20px; font-size: 16px; background: #007bff; color: white; border: none; border-radius: 5px; cursor: pointer;">
                    In biên lai
                </button>
                <button onclick="window.close()" style="padding: 10px 20px; font-size: 16px; background: #6c757d; color: white; border: none; border-radius: 5px; cursor: pointer; margin-left: 10px;">
                    Đóng
                </button>
            </div>
        </body>
        </html>
        `;
        
        res.send(receiptHTML);
        
    } catch (error) {
        console.error("Error generating receipt:", error);
        res.status(500).send("Lỗi khi tạo biên lai: " + error.message);
    }
});

// Helper function to get status text in Vietnamese
function getStatusText(status) {
    switch(status) {
        case 'pending':
            return 'Chờ xử lý';
        case 'in-progress':
            return 'Đang xử lý';
        case 'completed':
            return 'Hoàn thành';
        case 'cancelled':
            return 'Đã hủy';
        default:
            return status;
    }
}

// Middleware functions to ensure authentication and role permissions
function ensureAuthenticated(req, res, next) {
    if (req.session.userId) {
        return next();
    }
    res.redirect("/login");
}

function ensureAdmin(req, res, next) {
    if (req.session.role === 'admin') {
        return next();
    }
    res.status(403).send("Access Denied: Admin privileges required");
}

function ensureToQuan(req, res, next) {
    if (req.session.role === 'toquan') {
        return next();
    }
    res.status(403).send("Access Denied: Team Leader privileges required");
}
function ensureToPho(req, res, next) {
    if (req.session.role === 'topho') {
        return next();
    }
    res.status(403).send("Access Denied: Team Leader privileges required");
}
function getPaymentMethodText(method) {
    switch(method) {
        case 'cash': return 'Tiền mặt';
        case 'bank': return 'Chuyển khoản';
        case 'qr': return 'Quét mã QR';
        default: return 'Tiền mặt';
    }
}

function numberToWords(num) {
    if (num === 0) return "không";
    
    const ones = ["", "một", "hai", "ba", "bốn", "năm", "sáu", "bảy", "tám", "chín"];
    const tens = ["", "", "hai mươi", "ba mươi", "bốn mươi", "năm mươi", "sáu mươi", "bảy mươi", "tám mươi", "chín mươi"];
    const hundreds = ["", "một trăm", "hai trăm", "ba trăm", "bốn trăm", "năm trăm", "sáu trăm", "bảy trăm", "tám trăm", "chín trăm"];
    
    function convertGroupOfThree(n) {
        let result = "";
        
        const hundred = Math.floor(n / 100);
        const ten = Math.floor((n % 100) / 10);
        const one = n % 10;
        
        if (hundred > 0) {
            result += hundreds[hundred];
        }
        
        if (ten > 1) {
            result += (result ? " " : "") + tens[ten];
            if (one > 0) {
                result += " " + ones[one];
            }
        } else if (ten === 1) {
            result += (result ? " " : "") + "mười";
            if (one > 0) {
                result += " " + ones[one];
            }
        } else if (one > 0) {
            result += (result ? " " : "") + "lẻ " + ones[one];
        }
        
        return result;
    }
    
    if (num < 1000) {
        return convertGroupOfThree(num);
    }
    
    const billion = Math.floor(num / 1000000000);
    const million = Math.floor((num % 1000000000) / 1000000);
    const thousand = Math.floor((num % 1000000) / 1000);
    const remainder = num % 1000;
    
    let result = "";
    
    if (billion > 0) {
        result += convertGroupOfThree(billion) + " tỷ";
    }
    
    if (million > 0) {
        result += (result ? " " : "") + convertGroupOfThree(million) + " triệu";
    }
    
    if (thousand > 0) {
        result += (result ? " " : "") + convertGroupOfThree(thousand) + " nghìn";
    }
    
    if (remainder > 0) {
        result += (result ? " " : "") + convertGroupOfThree(remainder);
    }
    
    return result.trim();
}
module.exports = app;

// Start the server
const port = process.env.PORT || 5000;
connectDatabase().then(() => {
    app.listen(port, () => {
        console.log(`Apartment Management System running on port ${port}`);
    });
}).catch((err) => {
    console.error('Database cannot be connected:', err.message);
    process.exitCode = 1;
});