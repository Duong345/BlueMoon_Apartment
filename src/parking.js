const mongoose = require("mongoose");

const VEHICLE_TYPES = ["motorbike", "car", "bicycle"];
const PARKING_FEE_RATES = Object.freeze({
    bicycle: 50000,
    motorbike: 150000,
    car: 500000
});

const PAYMENT_METHODS = ["cash", "bank", "qr"];
const VEHICLE_STATUS_FILTERS = ["pending", "active", "suspended", "cancelled"];

function getDefaultModels() {
    const config = require("./config");
    return {
        ResidentProfileCollection: config.ResidentProfileCollection,
        VehicleRegistrationCollection: config.VehicleRegistrationCollection,
        ParkingFeeCollection: config.ParkingFeeCollection,
        VehicleLogCollection: config.VehicleLogCollection,
        ParkingNotificationCollection: config.ParkingNotificationCollection
    };
}

function normalizeLicensePlate(value) {
    return String(value || "").trim().toUpperCase();
}

function validateVehicleRegistration(body, fallbackApartment = "A0101") {
    const data = {
        apartment: String(body.apartment || fallbackApartment || "").trim().toUpperCase(),
        vehicleType: String(body.vehicleType || "").trim().toLowerCase(),
        licensePlate: normalizeLicensePlate(body.licensePlate),
        vehicleBrand: String(body.vehicleBrand || "").trim(),
        vehicleModel: String(body.vehicleModel || "").trim(),
        vehicleColor: String(body.vehicleColor || "").trim(),
        parkingSpot: String(body.parkingSpot || "").trim().toUpperCase(),
        notes: String(body.notes || "").trim()
    };

    const errors = [];
    if (!/^[A-Z0-9-]{2,20}$/.test(data.apartment)) {
        errors.push("Mã căn hộ không hợp lệ (ví dụ: A0101 hoặc A-1201)");
    }
    if (!VEHICLE_TYPES.includes(data.vehicleType)) {
        errors.push("Loại xe phải là xe máy (motorbike), ô tô (car) hoặc xe đạp (bicycle)");
    }
    if (!/^[A-Z0-9.-]{5,20}$/.test(data.licensePlate)) {
        errors.push("Biển số xe phải có từ 5 đến 20 ký tự hợp lệ (ví dụ: 29A-12345)");
    }
    if (data.vehicleBrand.length < 2 || data.vehicleBrand.length > 60) {
        errors.push("Hãng xe phải có từ 2 đến 60 ký tự");
    }
    if (data.vehicleColor.length < 2 || data.vehicleColor.length > 40) {
        errors.push("Màu xe phải có từ 2 đến 40 ký tự");
    }
    if (!/^[A-Z0-9-]{2,30}$/.test(data.parkingSpot)) {
        errors.push("Vị trí đỗ xe không hợp lệ (ví dụ: B1-MOTOR-01)");
    }

    return { data, errors };
}

function generateCardNumber() {
    const timestamp = Date.now().toString().slice(-6);
    const random = Math.floor(Math.random() * 100).toString().padStart(2, "0");
    return `BM${timestamp}${random}`;
}

async function getResidentApartment(userId, models = getDefaultModels()) {
    const profile = await models.ResidentProfileCollection.findOne({ userId: String(userId) }).lean();
    return profile && profile.apartment ? profile.apartment : "A0101";
}

async function createParkingNotification(
    recipientId,
    recipientName,
    apartment,
    title,
    message,
    type,
    relatedVehicle = null,
    models = getDefaultModels()
) {
    return models.ParkingNotificationCollection.create({
        recipient: String(recipientId),
        recipientName,
        apartment: apartment || "",
        title,
        message,
        type,
        relatedVehicle
    });
}

async function createInitialParkingFee(registration, now = new Date(), models = getDefaultModels()) {
    const fromDate = new Date(now.getFullYear(), now.getMonth(), 1);
    const nextMonthStart = new Date(now.getFullYear(), now.getMonth() + 1, 1);
    const toDate = new Date(now.getFullYear(), now.getMonth() + 1, 0);
    const dueDate = new Date(now.getFullYear(), now.getMonth() + 1, 5);

    const existingFee = await models.ParkingFeeCollection.findOne({
        vehicleRegistration: registration._id,
        fromDate: { $gte: fromDate, $lt: nextMonthStart }
    }).lean();

    if (existingFee) return existingFee;

    const feeAmount = PARKING_FEE_RATES[registration.vehicleType] || 100000;
    const parkingFee = await models.ParkingFeeCollection.create({
        vehicleRegistration: registration._id,
        resident: String(registration.resident),
        residentName: registration.residentName,
        apartment: registration.apartment,
        licensePlate: registration.licensePlate,
        vehicleType: registration.vehicleType,
        feeAmount,
        feeType: "monthly",
        fromDate,
        toDate,
        dueDate,
        status: "unpaid"
    });

    await createParkingNotification(
        registration.resident,
        registration.residentName,
        registration.apartment,
        "Phí gửi xe tháng mới",
        `Phí gửi xe cho biển số ${registration.licensePlate} đã được tạo. Số tiền: ${feeAmount.toLocaleString("vi-VN")} VNĐ. Hạn nộp: ${dueDate.toLocaleDateString("vi-VN")}.`,
        "fee_due",
        registration._id,
        models
    );

    return parkingFee;
}

async function createMonthlyParkingFees(now = new Date(), models = getDefaultModels()) {
    const activeVehicles = await models.VehicleRegistrationCollection.find({ status: "active" }).lean();
    const created = [];
    for (const vehicle of activeVehicles) {
        const fee = await createInitialParkingFee(vehicle, now, models);
        if (fee) created.push(fee);
    }
    return created;
}

function registerParkingRoutes(app, { ensureAuthenticated, ensureCuDan, ensureToQuan }, customModels = null) {
    const models = customModels || getDefaultModels();
    const {
        VehicleRegistrationCollection,
        ParkingFeeCollection,
        VehicleLogCollection,
        ParkingNotificationCollection
    } = models;
    // ===============================
    // CƯ DÂN: ĐĂNG KÝ XE, PHÍ GỬI XE & THÔNG BÁO
    // ===============================

    app.get("/cudan/parking/register", ensureAuthenticated, ensureCuDan, async (req, res) => {
        try {
            const userId = String(req.session.userId);
            const [apartment, vehicles, fees, notifications] = await Promise.all([
                getResidentApartment(userId, models),
                VehicleRegistrationCollection.find({ resident: userId }).sort({ registrationDate: -1 }).lean(),
                ParkingFeeCollection.find({ resident: userId }).sort({ createdAt: -1 }).lean(),
                ParkingNotificationCollection.find({ recipient: userId }).sort({ createdAt: -1 }).limit(15).lean()
            ]);

            const success =
                req.query.success === "1"
                    ? "Đăng ký xe thành công! Đơn đăng ký đã được gửi đến Tổ trưởng để xét duyệt."
                    : null;

            return res.render("parking/vehicle-register", {
                apartment,
                vehicles,
                fees,
                notifications,
                errors: [],
                success,
                formData: { apartment }
            });
        } catch (error) {
            console.error("Error loading vehicle registration page:", error);
            return res.status(500).send("Lỗi tải trang đăng ký gửi xe");
        }
    });

    app.post("/cudan/parking/register", ensureAuthenticated, ensureCuDan, async (req, res) => {
        try {
            const userId = String(req.session.userId);
            const residentName = req.session.name;
            const savedApartment = await getResidentApartment(userId, models);
            const { data, errors } = validateVehicleRegistration(req.body, savedApartment);

            const renderWithError = async (errorList, statusCode = 400) => {
                const [vehicles, fees, notifications] = await Promise.all([
                    VehicleRegistrationCollection.find({ resident: userId }).sort({ registrationDate: -1 }).lean(),
                    ParkingFeeCollection.find({ resident: userId }).sort({ createdAt: -1 }).lean(),
                    ParkingNotificationCollection.find({ recipient: userId }).sort({ createdAt: -1 }).limit(15).lean()
                ]);
                return res.status(statusCode).render("parking/vehicle-register", {
                    apartment: savedApartment || data.apartment,
                    vehicles,
                    fees,
                    notifications,
                    errors: errorList,
                    success: null,
                    formData: data
                });
            };

            if (errors.length) {
                return renderWithError(errors, 400);
            }

            const existingVehicle = await VehicleRegistrationCollection.findOne({
                licensePlate: data.licensePlate
            }).lean();

            if (existingVehicle) {
                return renderWithError(["Biển số xe này đã được đăng ký trong hệ thống"], 409);
            }

            const newVehicle = await VehicleRegistrationCollection.create({
                resident: userId,
                residentName,
                apartment: data.apartment,
                vehicleType: data.vehicleType,
                licensePlate: data.licensePlate,
                vehicleBrand: data.vehicleBrand,
                vehicleModel: data.vehicleModel,
                vehicleColor: data.vehicleColor,
                parkingSpot: data.parkingSpot,
                notes: data.notes,
                status: "pending"
            });

            await createParkingNotification(
                "toquan",
                "Ban quản lý / Tổ trưởng",
                data.apartment,
                "Đăng ký xe mới cần duyệt",
                `Cư dân ${residentName} (căn hộ ${data.apartment}) đã đăng ký xe ${data.vehicleType} biển số ${data.licensePlate}.`,
                "general",
                newVehicle._id,
                models
            );

            return res.redirect("/cudan/parking/register?success=1");
        } catch (error) {
            console.error("Error registering vehicle:", error);
            return res.status(500).send("Lỗi khi đăng ký xe");
        }
    });

    app.get("/api/cudan/parking-fees", ensureAuthenticated, ensureCuDan, async (req, res) => {
        try {
            const filter = { resident: String(req.session.userId) };
            if (req.query.status && ["unpaid", "paid", "overdue"].includes(String(req.query.status))) {
                filter.status = String(req.query.status);
            }
            const parkingFees = await ParkingFeeCollection.find(filter)
                .populate("vehicleRegistration")
                .sort({ createdAt: -1 })
                .lean();

            return res.json({ success: true, data: parkingFees });
        } catch (error) {
            console.error("Error fetching parking fees:", error);
            return res.status(500).json({ success: false, error: "Lỗi tải danh sách phí gửi xe" });
        }
    });

    app.post("/cudan/parking/pay-fee", ensureAuthenticated, ensureCuDan, async (req, res) => {
        try {
            const feeId = String(req.body.feeId || "").trim();
            const paymentMethod = String(req.body.paymentMethod || "cash").trim().toLowerCase();
            const paymentDate = req.body.ngayNop ? new Date(req.body.ngayNop) : new Date();

            if (!mongoose.isValidObjectId(feeId)) {
                return res.status(400).json({ success: false, error: "Mã khoản phí không hợp lệ" });
            }
            if (!PAYMENT_METHODS.includes(paymentMethod)) {
                return res.status(400).json({ success: false, error: "Phương thức thanh toán không hợp lệ" });
            }
            if (Number.isNaN(paymentDate.getTime())) {
                return res.status(400).json({ success: false, error: "Ngày nộp không hợp lệ" });
            }

            const fee = await ParkingFeeCollection.findById(feeId);
            if (!fee) {
                return res.status(404).json({ success: false, error: "Không tìm thấy khoản phí" });
            }
            if (String(fee.resident) !== String(req.session.userId)) {
                return res.status(403).json({ success: false, error: "Bạn không có quyền thanh toán khoản phí này" });
            }
            if (fee.status === "paid") {
                return res.status(400).json({ success: false, error: "Khoản phí gửi xe này đã được thanh toán trước đó" });
            }

            fee.status = "paid";
            fee.paidDate = paymentDate;
            fee.paymentMethod = paymentMethod;
            fee.paidBy = req.session.name;
            await fee.save();

            await createParkingNotification(
                req.session.userId,
                req.session.name,
                fee.apartment,
                "Thanh toán phí gửi xe thành công",
                `Bạn đã thanh toán phí gửi xe biển số ${fee.licensePlate} số tiền ${fee.feeAmount.toLocaleString("vi-VN")} VNĐ.`,
                "fee_due",
                fee.vehicleRegistration,
                models
            );

            return res.json({ success: true, message: "Thanh toán phí gửi xe thành công!", data: fee });
        } catch (error) {
            console.error("Error paying parking fee:", error);
            return res.status(500).json({ success: false, error: "Lỗi khi thanh toán phí gửi xe" });
        }
    });

    app.get("/api/cudan/parking-notifications", ensureAuthenticated, ensureCuDan, async (req, res) => {
        try {
            const notifications = await ParkingNotificationCollection.find({
                recipient: String(req.session.userId)
            })
                .sort({ createdAt: -1 })
                .limit(20)
                .lean();

            return res.json({ success: true, data: notifications });
        } catch (error) {
            console.error("Error fetching parking notifications:", error);
            return res.status(500).json({ success: false, error: "Lỗi tải thông báo gửi xe" });
        }
    });

    app.post("/api/cudan/parking-notifications/mark-read", ensureAuthenticated, ensureCuDan, async (req, res) => {
        try {
            const { notificationId, markAll } = req.body;
            const userId = String(req.session.userId);

            if (markAll) {
                await ParkingNotificationCollection.updateMany(
                    { recipient: userId, isRead: false },
                    { isRead: true, readAt: new Date() }
                );
            } else if (notificationId) {
                if (!mongoose.isValidObjectId(notificationId)) {
                    return res.status(400).json({ success: false, error: "Mã thông báo không hợp lệ" });
                }
                await ParkingNotificationCollection.findOneAndUpdate(
                    { _id: notificationId, recipient: userId },
                    { isRead: true, readAt: new Date() }
                );
            } else {
                return res.status(400).json({ success: false, error: "Thiếu thông tin thông báo cần cập nhật" });
            }

            return res.json({ success: true, message: "Cập nhật thông báo thành công" });
        } catch (error) {
            console.error("Error updating notifications:", error);
            return res.status(500).json({ success: false, error: "Lỗi cập nhật thông báo" });
        }
    });

    // ===============================
    // TỔ TRƯỞNG: DUYỆT ĐĂNG KÝ XE & NHẬT KÝ RA VÀO
    // ===============================

    app.get("/admin/parking/registrations", ensureAuthenticated, ensureToQuan, async (req, res) => {
        try {
            const status = String(req.query.status || "").trim().toLowerCase();
            const vehicleType = String(req.query.vehicleType || "").trim().toLowerCase();

            const filter = {};
            if (VEHICLE_STATUS_FILTERS.includes(status)) filter.status = status;
            if (VEHICLE_TYPES.includes(vehicleType)) filter.vehicleType = vehicleType;

            const [
                registrations,
                pendingCount,
                activeCount,
                suspendedCount,
                cancelledCount,
                vehicleLogs
            ] = await Promise.all([
                VehicleRegistrationCollection.find(filter).sort({ registrationDate: -1 }).lean(),
                VehicleRegistrationCollection.countDocuments({ status: "pending" }),
                VehicleRegistrationCollection.countDocuments({ status: "active" }),
                VehicleRegistrationCollection.countDocuments({ status: "suspended" }),
                VehicleRegistrationCollection.countDocuments({ status: "cancelled" }),
                VehicleLogCollection.find().sort({ entryTime: -1 }).limit(30).lean()
            ]);

            return res.render("admin/parking-registrations", {
                registrations,
                pendingCount,
                activeCount,
                suspendedCount,
                cancelledCount,
                vehicleLogs,
                currentFilter: { status, vehicleType }
            });
        } catch (error) {
            console.error("Error loading vehicle registrations:", error);
            return res.status(500).send("Lỗi tải danh sách đăng ký gửi xe");
        }
    });

    app.post("/admin/parking/approve/:id", ensureAuthenticated, ensureToQuan, async (req, res) => {
        try {
            if (!mongoose.isValidObjectId(req.params.id)) {
                return res.status(400).json({ success: false, error: "Mã đăng ký xe không hợp lệ" });
            }

            const registration = await VehicleRegistrationCollection.findById(req.params.id);
            if (!registration) {
                return res.status(404).json({ success: false, error: "Không tìm thấy đăng ký xe" });
            }
            if (registration.status !== "pending") {
                return res.status(400).json({
                    success: false,
                    error: "Chỉ có thể duyệt đơn đăng ký đang ở trạng thái chờ duyệt"
                });
            }

            const requestedCard = String(req.body.cardNumber || "").trim().toUpperCase();
            if (requestedCard && !/^[A-Z0-9-]{4,20}$/.test(requestedCard)) {
                return res.status(400).json({ success: false, error: "Mã thẻ gửi xe không hợp lệ" });
            }

            const finalCardNumber = requestedCard || generateCardNumber();
            const duplicateCard = await VehicleRegistrationCollection.findOne({
                cardNumber: finalCardNumber,
                _id: { $ne: registration._id }
            }).lean();
            if (duplicateCard) {
                return res.status(409).json({ success: false, error: "Mã thẻ gửi xe đã tồn tại" });
            }

            registration.status = "active";
            registration.cardNumber = finalCardNumber;
            registration.approvedBy = req.session.name;
            registration.approvedAt = new Date();
            await registration.save();

            await createParkingNotification(
                registration.resident,
                registration.residentName,
                registration.apartment,
                "Đăng ký xe được duyệt",
                `Đăng ký xe ${registration.vehicleType} biển số ${registration.licensePlate} đã được duyệt. Mã thẻ gửi xe của bạn là: ${finalCardNumber}.`,
                "registration_approved",
                registration._id,
                models
            );

            const initialFee = await createInitialParkingFee(registration, new Date(), models);

            return res.json({
                success: true,
                message: "Duyệt đăng ký xe thành công",
                data: { registration, initialFee }
            });
        } catch (error) {
            console.error("Error approving vehicle registration:", error);
            return res.status(500).json({ success: false, error: "Lỗi khi duyệt đăng ký xe" });
        }
    });

    app.post("/admin/parking/reject/:id", ensureAuthenticated, ensureToQuan, async (req, res) => {
        try {
            if (!mongoose.isValidObjectId(req.params.id)) {
                return res.status(400).json({ success: false, error: "Mã đăng ký xe không hợp lệ" });
            }

            const registration = await VehicleRegistrationCollection.findById(req.params.id);
            if (!registration) {
                return res.status(404).json({ success: false, error: "Không tìm thấy đăng ký xe" });
            }
            if (registration.status !== "pending") {
                return res.status(400).json({
                    success: false,
                    error: "Chỉ có thể từ chối đơn đăng ký đang ở trạng thái chờ duyệt"
                });
            }

            const reason = String(req.body.reason || "").trim() || "Không đáp ứng yêu cầu";
            registration.status = "cancelled";
            registration.notes = `Từ chối: ${reason}`;
            registration.approvedBy = req.session.name;
            registration.approvedAt = new Date();
            await registration.save();

            await createParkingNotification(
                registration.resident,
                registration.residentName,
                registration.apartment,
                "Đăng ký xe bị từ chối",
                `Đăng ký xe ${registration.vehicleType} biển số ${registration.licensePlate} bị từ chối. Lý do: ${reason}.`,
                "registration_rejected",
                registration._id,
                models
            );

            return res.json({
                success: true,
                message: "Từ chối đăng ký xe thành công",
                data: registration
            });
        } catch (error) {
            console.error("Error rejecting vehicle registration:", error);
            return res.status(500).json({ success: false, error: "Lỗi khi từ chối đăng ký xe" });
        }
    });

    app.post("/admin/parking/vehicle-entry", ensureAuthenticated, ensureToQuan, async (req, res) => {
        try {
            const licensePlate = normalizeLicensePlate(req.body.licensePlate);
            const entryTime = req.body.entryTime ? new Date(req.body.entryTime) : new Date();
            const notes = String(req.body.notes || "").trim();

            if (!licensePlate) {
                return res.status(400).json({ success: false, error: "Vui lòng nhập biển số xe" });
            }
            if (Number.isNaN(entryTime.getTime())) {
                return res.status(400).json({ success: false, error: "Thời điểm xe vào không hợp lệ" });
            }

            const vehicle = await VehicleRegistrationCollection.findOne({
                licensePlate,
                status: "active"
            }).lean();
            if (!vehicle) {
                return res.status(404).json({
                    success: false,
                    error: "Xe chưa được đăng ký hoặc chưa được duyệt hoạt động"
                });
            }

            const existingEntry = await VehicleLogCollection.findOne({
                vehicleRegistration: vehicle._id,
                status: "entered"
            }).lean();
            if (existingEntry) {
                return res.status(400).json({
                    success: false,
                    error: "Xe này đã ở trong bãi và chưa ghi nhận ra"
                });
            }

            const vehicleLog = await VehicleLogCollection.create({
                vehicleRegistration: vehicle._id,
                licensePlate: vehicle.licensePlate,
                vehicleType: vehicle.vehicleType,
                apartment: vehicle.apartment,
                entryTime,
                entryStaff: req.session.name,
                status: "entered",
                notes
            });

            return res.json({
                success: true,
                message: `Ghi nhận xe ${vehicle.licensePlate} vào bãi thành công`,
                data: vehicleLog
            });
        } catch (error) {
            console.error("Error recording vehicle entry:", error);
            return res.status(500).json({ success: false, error: "Lỗi khi ghi nhận xe vào" });
        }
    });

    app.post("/admin/parking/vehicle-exit", ensureAuthenticated, ensureToQuan, async (req, res) => {
        try {
            const licensePlate = normalizeLicensePlate(req.body.licensePlate);
            const exitTime = req.body.exitTime ? new Date(req.body.exitTime) : new Date();
            const notes = String(req.body.notes || "").trim();

            if (!licensePlate) {
                return res.status(400).json({ success: false, error: "Vui lòng nhập biển số xe" });
            }
            if (Number.isNaN(exitTime.getTime())) {
                return res.status(400).json({ success: false, error: "Thời điểm xe ra không hợp lệ" });
            }

            const vehicleLog = await VehicleLogCollection.findOne({
                licensePlate,
                status: "entered"
            });
            if (!vehicleLog) {
                return res.status(404).json({
                    success: false,
                    error: "Không tìm thấy lượt xe đang gửi trong bãi"
                });
            }
            if (exitTime < vehicleLog.entryTime) {
                return res.status(400).json({
                    success: false,
                    error: "Thời điểm xe ra không thể sớm hơn thời điểm xe vào"
                });
            }

            vehicleLog.exitTime = exitTime;
            vehicleLog.exitStaff = req.session.name;
            vehicleLog.status = "exited";
            if (notes) {
                vehicleLog.notes = vehicleLog.notes ? `${vehicleLog.notes} | Ra: ${notes}` : `Ra: ${notes}`;
            }
            await vehicleLog.save();

            return res.json({
                success: true,
                message: `Ghi nhận xe ${vehicleLog.licensePlate} ra khỏi bãi thành công`,
                data: vehicleLog
            });
        } catch (error) {
            console.error("Error recording vehicle exit:", error);
            return res.status(500).json({ success: false, error: "Lỗi khi ghi nhận xe ra" });
        }
    });

    app.get("/api/admin/parking/logs", ensureAuthenticated, ensureToQuan, async (req, res) => {
        try {
            const filter = {};
            if (req.query.status && ["entered", "exited"].includes(String(req.query.status))) {
                filter.status = String(req.query.status);
            }
            const logs = await VehicleLogCollection.find(filter).sort({ entryTime: -1 }).limit(50).lean();
            return res.json({ success: true, data: logs });
        } catch (error) {
            console.error("Error fetching vehicle logs:", error);
            return res.status(500).json({ success: false, error: "Lỗi tải nhật ký xe ra vào" });
        }
    });
}

module.exports = {
    normalizeLicensePlate,
    validateVehicleRegistration,
    generateCardNumber,
    createParkingNotification,
    createInitialParkingFee,
    createMonthlyParkingFees,
    registerParkingRoutes
};
