const { isObjectIdOrHexString } = require('mongoose');
const { FeedbackCollection, KhoanThuCollection, NopTienCollection } = require('./config');

function linkedOwnership(req) {
    return req.resident && {
        residentId: req.resident._id,
        apartmentId: req.resident.apartment._id
    };
}

function paymentScope(req) {
    return linkedOwnership(req) || {
        residentId: null,
        tenNguoiNop: req.session.name,
        canHo: req.residentApartment
    };
}

function findResidentPayments(req) {
    return NopTienCollection.find(paymentScope(req)).populate('khoanThu').sort({ ngayNop: -1 });
}

async function loadResidentFeeActivity(req, feeOrder) {
    const [fees, payments] = await Promise.all([
        KhoanThuCollection.find().sort(feeOrder),
        findResidentPayments(req)
    ]);
    const paidIds = new Set(payments.filter(payment => payment.khoanThu).map(payment => payment.khoanThu.id));
    const unpaidFees = fees.filter(fee => !paidIds.has(fee.id));
    return { fees, payments, unpaidFees };
}

function requestError(status, message) {
    return Object.assign(new Error(message), { status });
}

function parsePaymentDate(value) {
    const parts = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value);
    if (parts) {
        const [, day, month, year] = parts.map(Number);
        const date = new Date(year, month - 1, day);

        if (date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day) return date;
    } else if (/^\d{4}-\d{2}-\d{2}(?:$|T)/.test(value)) {
        const day = new Date(value.slice(0, 10));
        const date = new Date(value);

        if (!Number.isNaN(day.getTime()) && day.toISOString().slice(0, 10) === value.slice(0, 10)
            && !Number.isNaN(date.getTime())) return date;
    }

    throw requestError(400, 'Ngày thanh toán không hợp lệ.');
}

async function recordResidentPayment(req) {
    const { tenKhoanThu, ngayNop, paymentMethod } = req.body;
    const method = paymentMethod || 'cash';
    if (typeof tenKhoanThu !== 'string' || typeof ngayNop !== 'string' || !tenKhoanThu || !ngayNop) {
        throw requestError(400, 'Vui lòng điền đầy đủ thông tin bắt buộc.');
    }
    if (!isObjectIdOrHexString(tenKhoanThu)) throw requestError(404, 'Không tìm thấy khoản thu.');
    if (!['cash', 'bank', 'qr'].includes(method)) throw requestError(400, 'Phương thức thanh toán không hợp lệ.');

    const paymentDate = parsePaymentDate(ngayNop);
    const fee = await KhoanThuCollection.findById(tenKhoanThu);
    if (!fee) throw requestError(404, 'Không tìm thấy khoản thu.');

    const ownership = linkedOwnership(req);
    if (ownership) await NopTienCollection.init();

    const duplicateMessage = 'Bạn đã thanh toán khoản phí này rồi.';
    if (await NopTienCollection.exists({ ...paymentScope(req), khoanThu: fee._id })) {
        throw requestError(400, duplicateMessage);
    }

    try {
        const payment = await NopTienCollection.create({
            ...ownership,
            khoanThu: fee._id,
            tenNguoiNop: req.session.name,
            ngayNop: paymentDate,
            soTien: fee.soTien,
            phuongThucThanhToan: method,
            nguoiThu: 'self-service',
            canHo: req.residentApartment,
            trangThai: fee.hanThanhToan && paymentDate > fee.hanThanhToan ? 'late' : 'on-time'
        });
        return { fee, payment };
    } catch (error) {
        if (error.code === 11000) throw requestError(400, duplicateMessage);
        throw error;
    }
}

function findResidentFeedback(req) {
    const scope = linkedOwnership(req) || {
        residentId: null,
        resident: req.session.name,
        apartment: req.residentApartment
    };
    return FeedbackCollection.find(scope).sort({ createdAt: -1 });
}

async function submitResidentFeedback(req) {
    const { title, description, category } = req.body;
    if (typeof title !== 'string' || !title.trim() || typeof description !== 'string' || !description.trim()
        || !category) {
        throw requestError(400, 'Vui lòng điền đầy đủ thông tin bắt buộc.');
    }
    if (!FeedbackCollection.schema.path('category').enumValues.includes(category)) {
        throw requestError(400, 'Loại phản ánh không hợp lệ.');
    }

    return FeedbackCollection.create({
        ...linkedOwnership(req),
        resident: req.session.name,
        apartment: req.residentApartment,
        title: title.trim(),
        description: description.trim(),
        category
    });
}

module.exports = { findResidentPayments, loadResidentFeeActivity, recordResidentPayment, findResidentFeedback, submitResidentFeedback };
