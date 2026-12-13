const path = require("path");
const request = require("supertest");
const express = require("express");
const session = require("express-session");
const mongoose = require("mongoose");
const {
    normalizeLicensePlate,
    validateVehicleRegistration,
    generateCardNumber,
    createMonthlyParkingFees,
    registerParkingRoutes
} = require("../../src/parking");

function createTestModels(conn) {
    const ResidentProfileSchema = new mongoose.Schema({
        userId: { type: String, required: true, unique: true },
        name: { type: String, required: true },
        apartment: { type: String, required: true }
    });

    const VehicleRegistrationSchema = new mongoose.Schema({
        resident: { type: String, required: true, trim: true },
        residentName: { type: String, required: true, trim: true },
        apartment: { type: String, required: true, trim: true, uppercase: true },
        vehicleType: { type: String, enum: ["motorbike", "car", "bicycle"], required: true },
        licensePlate: { type: String, required: true, unique: true, trim: true, uppercase: true },
        vehicleBrand: { type: String, required: true, trim: true },
        vehicleModel: { type: String, default: "", trim: true },
        vehicleColor: { type: String, required: true, trim: true },
        parkingSpot: { type: String, required: true, trim: true, uppercase: true },
        registrationDate: { type: Date, default: Date.now },
        status: {
            type: String,
            enum: ["pending", "active", "suspended", "cancelled"],
            default: "pending"
        },
        cardNumber: { type: String, unique: true, sparse: true, trim: true, uppercase: true },
        notes: { type: String, default: "", trim: true },
        approvedBy: { type: String, default: "", trim: true },
        approvedAt: { type: Date, default: null }
    }, { timestamps: true });

    const ParkingFeeSchema = new mongoose.Schema({
        vehicleRegistration: { type: mongoose.Schema.Types.ObjectId, ref: "vehicleregistrations", required: true },
        resident: { type: String, required: true, trim: true },
        residentName: { type: String, required: true, trim: true },
        apartment: { type: String, required: true, trim: true, uppercase: true },
        licensePlate: { type: String, required: true, trim: true, uppercase: true },
        vehicleType: { type: String, enum: ["motorbike", "car", "bicycle"], required: true },
        feeAmount: { type: Number, required: true, min: 0 },
        feeType: { type: String, enum: ["monthly", "yearly"], default: "monthly" },
        fromDate: { type: Date, required: true },
        toDate: { type: Date, required: true },
        dueDate: { type: Date, required: true },
        status: { type: String, enum: ["unpaid", "paid", "overdue"], default: "unpaid" },
        paidDate: { type: Date, default: null },
        paymentMethod: { type: String, enum: ["cash", "bank", "qr"] },
        paidBy: { type: String, default: "", trim: true },
        notes: { type: String, default: "", trim: true }
    }, { timestamps: true });

    const VehicleLogSchema = new mongoose.Schema({
        vehicleRegistration: { type: mongoose.Schema.Types.ObjectId, ref: "vehicleregistrations", required: true },
        licensePlate: { type: String, required: true, trim: true, uppercase: true },
        vehicleType: { type: String, enum: ["motorbike", "car", "bicycle"], required: true },
        apartment: { type: String, required: true, trim: true, uppercase: true },
        entryTime: { type: Date, required: true, default: Date.now },
        exitTime: { type: Date, default: null },
        entryStaff: { type: String, required: true, trim: true },
        exitStaff: { type: String, default: "", trim: true },
        status: { type: String, enum: ["entered", "exited"], default: "entered" },
        notes: { type: String, default: "", trim: true }
    }, { timestamps: true });

    const ParkingNotificationSchema = new mongoose.Schema({
        recipient: { type: String, required: true, trim: true },
        recipientName: { type: String, required: true, trim: true },
        apartment: { type: String, default: "", trim: true, uppercase: true },
        title: { type: String, required: true, trim: true },
        message: { type: String, required: true, trim: true },
        type: {
            type: String,
            enum: ["fee_due", "registration_approved", "registration_rejected", "incident", "general"],
            required: true
        },
        relatedVehicle: { type: mongoose.Schema.Types.ObjectId, ref: "vehicleregistrations", default: null },
        isRead: { type: Boolean, default: false },
        readAt: { type: Date, default: null }
    }, { timestamps: true });

    return {
        ResidentProfileCollection: conn.models.residentprofiles || conn.model("residentprofiles", ResidentProfileSchema),
        VehicleRegistrationCollection: conn.models.vehicleregistrations || conn.model("vehicleregistrations", VehicleRegistrationSchema),
        ParkingFeeCollection: conn.models.parkingfees || conn.model("parkingfees", ParkingFeeSchema),
        VehicleLogCollection: conn.models.vehiclelogs || conn.model("vehiclelogs", VehicleLogSchema),
        ParkingNotificationCollection: conn.models.parkingnotifications || conn.model("parkingnotifications", ParkingNotificationSchema)
    };
}

describe("Parking Management (TV5) unit tests", () => {
    beforeAll(async () => {
        if (global.testConfig && global.testConfig.testConnection) {
            await global.testConfig.testConnection.asPromise();
        }
    });

    test("normalizeLicensePlate trims and uppercases license plate", () => {
        expect(normalizeLicensePlate("  29a-123.45 ")).toBe("29A-123.45");
        expect(normalizeLicensePlate("")).toBe("");
    });

    test("validateVehicleRegistration accepts valid registration data", () => {
        const { data, errors } = validateVehicleRegistration({
            apartment: "a0101",
            vehicleType: "motorbike",
            licensePlate: "29a-12345",
            vehicleBrand: "Honda",
            vehicleModel: "Vision",
            vehicleColor: "Đỏ",
            parkingSpot: "b1-motor-01",
            notes: "Xe chính chủ"
        });

        expect(errors).toHaveLength(0);
        expect(data.apartment).toBe("A0101");
        expect(data.licensePlate).toBe("29A-12345");
        expect(data.parkingSpot).toBe("B1-MOTOR-01");
    });

    test("validateVehicleRegistration reports validation errors for invalid payload", () => {
        const { errors } = validateVehicleRegistration({
            apartment: "!",
            vehicleType: "truck",
            licensePlate: "12",
            vehicleBrand: "A",
            vehicleColor: "",
            parkingSpot: ""
        });

        expect(errors.length).toBe(6);
    });

    test("generateCardNumber produces BM-prefixed card number", () => {
        expect(generateCardNumber()).toMatch(/^BM\d{8}$/);
    });
});

describe("Parking Management (TV5) integration routes", () => {
    let app;
    let models;
    let cudanAgent;
    let otherCuDanAgent;
    let toquanAgent;

    beforeAll(async () => {
        models = createTestModels(global.testConfig.testConnection);

        app = express();
        app.set("view engine", "ejs");
        app.set("views", path.join(__dirname, "../../views"));
        app.use(express.json());
        app.use(express.urlencoded({ extended: true }));
        app.use(session({
            secret: "test-parking-secret",
            resave: false,
            saveUninitialized: true,
            cookie: { secure: false }
        }));

        app.use((req, res, next) => {
            res.locals.user = {
                name: req.session.name || null,
                role: req.session.role || null,
                id: req.session.userId || null
            };
            next();
        });

        app.post("/test-login", (req, res) => {
            req.session.userId = req.body.userId;
            req.session.name = req.body.name;
            req.session.role = req.body.role;
            res.json({ success: true });
        });

        const ensureAuthenticated = (req, res, next) => {
            if (req.session.userId) return next();
            return res.status(401).json({ error: "Authentication required" });
        };
        const ensureCuDan = (req, res, next) => {
            if (req.session.role === "cudan") return next();
            return res.status(403).json({ error: "Resident privileges required" });
        };
        const ensureToQuan = (req, res, next) => {
            if (req.session.role === "toquan") return next();
            return res.status(403).json({ error: "Team Leader privileges required" });
        };

        registerParkingRoutes(app, { ensureAuthenticated, ensureCuDan, ensureToQuan }, models);

        cudanAgent = request.agent(app);
        await cudanAgent.post("/test-login").send({ userId: "10", name: "cudan1", role: "cudan" });

        otherCuDanAgent = request.agent(app);
        await otherCuDanAgent.post("/test-login").send({ userId: "11", name: "cudan2", role: "cudan" });

        toquanAgent = request.agent(app);
        await toquanAgent.post("/test-login").send({ userId: "3", name: "totruong", role: "toquan" });
    });

    beforeEach(async () => {
        await models.ResidentProfileCollection.create({
            userId: "10",
            name: "cudan1",
            apartment: "A-1201"
        });
    });

    test("blocks unauthenticated requests (401) and wrong roles (403)", async () => {
        const unauthRes = await request(app).get("/api/cudan/parking-fees");
        expect(unauthRes.status).toBe(401);

        const cudanToAdmin = await cudanAgent.get("/admin/parking/registrations");
        expect(cudanToAdmin.status).toBe(403);

        const toquanToCuDan = await toquanAgent.get("/cudan/parking/register");
        expect(toquanToCuDan.status).toBe(403);
    });

    test("full acceptance flow: register -> approve & issue card -> pay fee -> entry & exit", async () => {
        // 1. Cư dân đăng ký xe
        const registerRes = await cudanAgent
            .post("/cudan/parking/register")
            .send({
                apartment: "A-1201",
                vehicleType: "motorbike",
                licensePlate: "29a-12345",
                vehicleBrand: "Honda",
                vehicleModel: "Vision",
                vehicleColor: "Đỏ",
                parkingSpot: "B1-MOTOR-01"
            });

        expect(registerRes.status).toBe(302);
        expect(registerRes.headers.location).toBe("/cudan/parking/register?success=1");

        const savedVehicle = await models.VehicleRegistrationCollection.findOne({ licensePlate: "29A-12345" }).lean();
        expect(savedVehicle).toBeTruthy();
        expect(savedVehicle.status).toBe("pending");
        expect(savedVehicle.apartment).toBe("A-1201");

        // Đăng ký trùng biển số bị từ chối với 409
        const duplicateRes = await cudanAgent
            .post("/cudan/parking/register")
            .send({
                apartment: "A-1201",
                vehicleType: "motorbike",
                licensePlate: "29A-12345",
                vehicleBrand: "Honda",
                vehicleColor: "Đỏ",
                parkingSpot: "B1-MOTOR-02"
            });
        expect(duplicateRes.status).toBe(409);

        // 2. Tổ trưởng duyệt đăng ký và cấp thẻ
        const approveRes = await toquanAgent
            .post(`/admin/parking/approve/${savedVehicle._id}`)
            .send({ cardNumber: "BM999901" });

        expect(approveRes.status).toBe(200);
        expect(approveRes.body.success).toBe(true);
        expect(approveRes.body.data.registration.status).toBe("active");
        expect(approveRes.body.data.registration.cardNumber).toBe("BM999901");
        expect(approveRes.body.data.initialFee.feeAmount).toBe(150000);

        // Không thể duyệt lại đơn đã active
        const reApproveRes = await toquanAgent
            .post(`/admin/parking/approve/${savedVehicle._id}`)
            .send({});
        expect(reApproveRes.status).toBe(400);

        // 3. Cư dân xem phí, nộp phí và xem thông báo
        const feesRes = await cudanAgent.get("/api/cudan/parking-fees?status=unpaid");
        expect(feesRes.status).toBe(200);
        expect(feesRes.body.data).toHaveLength(1);
        const feeId = feesRes.body.data[0]._id;

        // Cư dân khác không được phép nộp hộ -> 403
        const forbiddenPay = await otherCuDanAgent
            .post("/cudan/parking/pay-fee")
            .send({ feeId, paymentMethod: "bank" });
        expect(forbiddenPay.status).toBe(403);

        // Nộp phí hợp lệ
        const payRes = await cudanAgent
            .post("/cudan/parking/pay-fee")
            .send({ feeId, paymentMethod: "bank" });
        expect(payRes.status).toBe(200);
        expect(payRes.body.success).toBe(true);
        expect(payRes.body.data.status).toBe("paid");

        // Chống nộp phí trùng -> 400
        const doublePayRes = await cudanAgent
            .post("/cudan/parking/pay-fee")
            .send({ feeId, paymentMethod: "cash" });
        expect(doublePayRes.status).toBe(400);

        // Đánh dấu đã đọc tất cả thông báo
        const notifRes = await cudanAgent.get("/api/cudan/parking-notifications");
        expect(notifRes.status).toBe(200);
        expect(notifRes.body.data.length).toBeGreaterThanOrEqual(2);

        const markReadRes = await cudanAgent
            .post("/api/cudan/parking-notifications/mark-read")
            .send({ markAll: true });
        expect(markReadRes.status).toBe(200);

        // 4. Tổ trưởng ghi nhận xe vào và xe ra
        const entryTime = new Date("2026-12-13T08:00:00Z").toISOString();
        const entryRes = await toquanAgent
            .post("/admin/parking/vehicle-entry")
            .send({ licensePlate: "29a-12345", entryTime, notes: "Cổng B1" });
        expect(entryRes.status).toBe(200);
        expect(entryRes.body.data.status).toBe("entered");

        // Xe đang trong bãi không thể ghi nhận vào lần 2 -> 400
        const duplicateEntry = await toquanAgent
            .post("/admin/parking/vehicle-entry")
            .send({ licensePlate: "29A-12345" });
        expect(duplicateEntry.status).toBe(400);

        // Thời điểm ra sớm hơn thời điểm vào -> 400
        const invalidExit = await toquanAgent
            .post("/admin/parking/vehicle-exit")
            .send({ licensePlate: "29A-12345", exitTime: new Date("2026-12-13T07:00:00Z").toISOString() });
        expect(invalidExit.status).toBe(400);

        // Ghi nhận xe ra hợp lệ
        const exitRes = await toquanAgent
            .post("/admin/parking/vehicle-exit")
            .send({ licensePlate: "29A-12345", exitTime: new Date("2026-12-13T17:30:00Z").toISOString(), notes: "Ra bình thường" });
        expect(exitRes.status).toBe(200);
        expect(exitRes.body.data.status).toBe("exited");

        // Kiểm tra API nhật ký ra vào
        const logsRes = await toquanAgent.get("/api/admin/parking/logs");
        expect(logsRes.status).toBe(200);
        expect(logsRes.body.data).toHaveLength(1);
        expect(logsRes.body.data[0].status).toBe("exited");
    });

    test("rejects pending registration and blocks entry for non-active vehicles", async () => {
        const reg = await models.VehicleRegistrationCollection.create({
            resident: "10",
            residentName: "cudan1",
            apartment: "A-1201",
            vehicleType: "car",
            licensePlate: "30G-88888",
            vehicleBrand: "Toyota",
            vehicleColor: "Trắng",
            parkingSpot: "B1-CAR-09",
            status: "pending"
        });

        const rejectRes = await toquanAgent
            .post(`/admin/parking/reject/${reg._id}`)
            .send({ reason: "Thiếu giấy đăng ký xe" });
        expect(rejectRes.status).toBe(200);
        expect(rejectRes.body.data.status).toBe("cancelled");

        // Xe bị từ chối không thể ghi nhận vào bãi -> 404
        const entryRes = await toquanAgent
            .post("/admin/parking/vehicle-entry")
            .send({ licensePlate: "30G-88888" });
        expect(entryRes.status).toBe(404);
    });

    test("createMonthlyParkingFees creates monthly fees once per active vehicle", async () => {
        await models.VehicleRegistrationCollection.create({
            resident: "10",
            residentName: "cudan1",
            apartment: "A-1201",
            vehicleType: "car",
            licensePlate: "30H-55555",
            vehicleBrand: "Mazda",
            vehicleColor: "Đen",
            parkingSpot: "B1-CAR-02",
            status: "active",
            cardNumber: "BM888802"
        });

        const now = new Date("2026-12-13T10:00:00Z");
        await createMonthlyParkingFees(now, models);
        await createMonthlyParkingFees(now, models);

        const fees = await models.ParkingFeeCollection.find({ licensePlate: "30H-55555" }).lean();
        expect(fees).toHaveLength(1);
        expect(fees[0].feeAmount).toBe(500000);
    });
});
