/**
 * Từ điển nhãn tiếng Việt đồng bộ với com.yofaso.shop.common.VietnameseLabels trong Backend.
 * Chuẩn hóa hiển thị toàn bộ các mã enum hệ thống sang tiếng Việt có dấu.
 */
export const VIETNAMESE_LABELS: Record<string, string> = {
  // Trạng thái đơn hàng
  CHO_XAC_NHAN: "Chờ xác nhận",
  DA_XAC_NHAN: "Đã xác nhận",
  DANG_CHUAN_BI_HANG: "Đang chuẩn bị hàng",
  DANG_DONG_GOI: "Đang đóng gói",
  CHO_GIAO_HANG: "Chờ giao hàng",
  CHO_SHIPPER: "Chờ shipper nhận",
  DANG_GIAO_HANG: "Đang giao hàng",
  HOAN_TAT: "Hoàn tất",
  DA_HUY: "Đã hủy",
  TRA_HANG: "Trả hàng",
  GIAO_HANG_THAT_BAI: "Giao hàng thất bại",
  HOAN_VE_KHO: "Hoàn về kho",
  DA_PHE_DUYET_BAN_GIAO: "Đã phê duyệt bàn giao",

  // Kênh bán hàng
  ONLINE_APP: "Online (App)",
  online_app: "Online (App)",
  TAI_QUAY_POS: "tại quầy thu ngân",
  tai_quay_pos: "tại quầy thu ngân",
  "Tại quầy (POS)": "tại quầy thu ngân",

  // Trạng thái & Phương thức thanh toán
  CHUA_THANH_TOAN: "Chưa thanh toán",
  DA_THANH_TOAN: "Đã thanh toán",
  DA_HOAN_TIEN: "Đã hoàn tiền",
  COD_TIEN_MAT_KHI_NHAN: "COD - Tiền mặt khi nhận",
  COD_VIETQR_KHI_NHAN: "COD - VietQR khi nhận",
  VIETQR_CHUYEN_KHOAN_ONLINE: "VietQR chuyển khoản online",
  TIEN_MAT_TAI_QUAY: "Tiền mặt tại quầy",
  VIETQR_TAI_QUAY: "VietQR tại quầy",
  DIEM_THUONG: "Thanh toán bằng điểm thưởng",

  // Trạng thái tài khoản & khuyến mãi
  HOAT_DONG: "Hoạt động",
  KHOA_TAM_THOI: "Khóa tạm thời",
  KHOA: "Đã khóa",
  HIEN_THI: "Đã hiển thị",
  AN: "Ẩn",
  DA_AN: "Đã ẩn vi phạm",
  DA_AN_VI_PHAM: "Đã ẩn vi phạm",
  TAM_NGUNG: "Tạm ngừng",
  TAM_DUNG: "Tạm dừng",
  DANG_DIEN_RA: "Đang diễn ra",
  KET_THUC: "Đã kết thúc",
  HET_HAN: "Hết hạn",
  HET_LUOT: "Hết lượt",

  // Kiểm duyệt đánh giá
  CHO_DUYET: "Chờ duyệt",
  DA_HIEN_THI: "Đã hiển thị",

  // Loại khuyến mãi & ví voucher
  PHAN_TRAM: "Phần trăm (%)",
  PERCENT: "Phần trăm (%)",
  TIEN_MAT_TRUC_TIEP: "Giảm tiền trực tiếp",
  SO_TIEN_CO_DINH: "Số tiền cố định",
  FIXED: "Giảm tiền trực tiếp",
  MIEN_PHI_VAN_CHUYEN: "Miễn phí vận chuyển",
  SHIPPING: "Miễn phí vận chuyển",
  CHUA_DUNG: "Chưa dùng",
  DA_DUNG: "Đã dùng",

  // Hạng thành viên
  DONG: "Đồng",
  BAC: "Bạc",
  VANG: "Vàng",
  KIM_CUONG: "Kim Cương",
  VIP: "VIP",
  VANG_LAI: "Khách vãng lai",

  // Giới tính
  NAM: "Nam",
  NU: "Nữ",
  KHAC: "Khác",
  UNISEX: "Unisex",

  // Ca làm việc POS
  DANG_MO: "Đang mở ca",
  DA_DONG_CHO_DUYET: "Đã đóng ca, chờ duyệt",
  DA_DUYET: "Đã duyệt",
  YEU_CAU_DEM_LAI: "Yêu cầu đếm lại",
  CHUA_MO_CA: "Chưa mở ca",

  // Biến động kho (BienDongKho.LoaiBienDong)
  BAN_TAI_QUAY: "Bán tại quầy",
  GIU_HANG_ONLINE: "Giữ hàng online",
  XUAT_KHO_GIAO_HANG: "Xuất kho giao hàng",
  NHAP_KHO_HANG_HOAN: "Nhập kho hàng hoàn",
  KIEM_KE_CAN_KHO: "Kiểm kê cân kho",
  NHAP_KHO_BO_SUNG: "Nhập kho bổ sung",
  KIEM_KE: "Kiểm kê cân kho",
  NHAP_HANG: "Nhập kho bổ sung",
  BAN_HANG: "Bán hàng",
  XUAT_HUY: "Xuất hủy",

  // Trạng thái tương tác gợi ý phối đồ (GoiYPhoiDo)
  CHUA_XEM: "Chưa xem",
  DA_THU_THEM: "Đã thử thêm",
  DA_THEM_GIO_HANG: "Đã thêm giỏ hàng",
  DA_MUA: "Đã mua",

  // Xếp hạng điểm thẩm mỹ 40/40/20 (XepHangThamMy)
  RECOMMENDED: "Nên phối",
  ACCEPTABLE: "Chấp nhận được",
  NEEDS_ADJUSTMENT: "Cần điều chỉnh",
  NOT_RECOMMENDED: "Không nên phối",

  // Phiên thử đồ ảo VTON & Khung hình
  CHO_XU_LY: "Chờ xử lý",
  DANG_RENDER_GPU: "Đang tạo ảnh thử đồ",
  THANH_CONG: "Thành công",
  THAT_BAI: "Thất bại",
  COMPLETED: "Hoàn tất",
  VALIDATING: "Đang kiểm tra tư thế",
  PREPROCESSING: "Đang chuẩn hóa ảnh",
  UPLOADING: "Đang tải ảnh lên AI",
  VTON_RENDER: "Đang ướm trang phục",
  DOWNLOADING: "Đang tải kết quả",
  SAVING: "Đang lưu vào tủ đồ",
  FULL_BODY: "Toàn thân",
  HALF_BODY: "Nửa thân",
  THREE_QUARTER: "Ba phần tư thân",
  KHONG_HOP_LE: "Không hợp lệ",

  // Trạng thái sản phẩm & biến thể
  BAN_NHAP: "Bản nháp",
  DANG_XU_LY_AI: "Đang xử lý AI",
  DANG_KINH_DOANH: "Đang kinh doanh",
  NGUNG_KINH_DOANH: "Ngừng kinh doanh",
  PENDING_SUBMIT: "Chờ gửi AI",
  QUEUED: "Đang xếp hàng",
  PROCESSING: "Đang xử lý",
  RECONCILING: "Đang đối soát",
  SYNC_FAILED: "Đồng bộ thất bại",
  FAILED: "Xử lý thất bại",
  CANCELLED: "Đã hủy",
  DANG_BAN: "Đang bán",
  HET_HANG: "Hết hàng",
  NGUNG_BAN: "Ngừng bán",

  // Thuộc tính sản phẩm & phân loại VTON / DeepFashion2
  OM_SAT: "Ôm sát",
  SUONG_VUA: "Suông vừa",
  RONG_OVERSIZE: "Rộng oversize",
  CAP_CAO: "Cạp cao",
  CAP_VUA: "Cạp vừa",
  CAP_TRE: "Cạp trễ",
  KHONG_AP_DUNG: "Không áp dụng",
  AO_CROPTOP: "Áo croptop",
  AO_TIEU_CHUAN: "Áo tiêu chuẩn",
  AO_DANG_DAI: "Áo dáng dài",
  NGAN_TREN_GOI: "Ngắn trên gối",
  LUNG_NGANG_GOI: "Lửng ngang gối",
  MIDI_QUA_GOI: "Midi qua gối",
  DAI_CHAM_GOT: "Dài chạm gót",
  VAI_TRON: "Vải trơn",
  HOA_TIET_NHO: "Họa tiết nhỏ",
  HOA_TIET_LON: "Họa tiết lớn",
  KE_SOC: "Kẻ sọc",
  KE_CARO: "Kẻ ca rô",
  IN_HINH: "In hình",
  upper_body: "Áo",
  lower_body: "Quần / chân váy",
  dress: "Đầm liền",
  short_sleeved_shirt: "Áo tay ngắn",
  long_sleeved_shirt: "Áo tay dài",
  shirt: "Áo",
  short_sleeved_outwear: "Áo khoác tay ngắn",
  long_sleeved_outwear: "Áo khoác tay dài",
  vest: "Áo không tay",
  sling: "Áo hai dây",
  shorts: "Quần ngắn",
  trousers: "Quần dài",
  skirt: "Chân váy",
  short_sleeved_dress: "Đầm tay ngắn",
  long_sleeved_dress: "Đầm tay dài",
  vest_dress: "Đầm không tay",
  sling_dress: "Đầm hai dây",

  // Thông báo, sắc thái đánh giá & kênh hội thoại
  CANH_BAO_KHO: "Cảnh báo kho",
  DON_HANG: "Đơn hàng",
  HE_THONG: "Hệ thống",
  KHUYEN_MAI: "Khuyến mãi",
  THU_DO_VTON: "Thử đồ ảo",
  TICH_CUC: "Tích cực",
  TRUNG_LAP: "Trung lập",
  TIEU_CUC: "Tiêu cực",
  TRO_LY_AI: "Trợ lý YoFi",
  CHU_SHOP: "Chủ shop",
  KHACH_HANG: "Khách hàng",
  NGOAI_PHAM_VI: "Ngoài phạm vi",

  // Vai trò
  ROLE_SHOP_ADMIN: "Chủ shop / Quản trị viên",
  ROLE_STAFF_CASHIER: "Thu ngân bán lẻ POS",
  ROLE_STAFF_WAREHOUSE: "Nhân viên kho",
  ROLE_STAFF_SHIPPER: "Nhân viên giao vận",
  ROLE_CUSTOMER: "Khách hàng",
  ROLE_WALK_IN_CUSTOMER: "Khách vãng lai",
  SHOP_ADMIN: "Chủ shop / Quản trị viên",
  STAFF_CASHIER: "Thu ngân bán lẻ POS",
  STAFF_WAREHOUSE: "Nhân viên kho",
  STAFF_SHIPPER: "Nhân viên giao vận",
  CUSTOMER: "Khách hàng",
  WALK_IN_CUSTOMER: "Khách vãng lai",

  // Sổ cái điểm thưởng
  CONG_MUA_HANG: "Tích điểm mua hàng",
  DOI_GIAM_GIA: "Đổi điểm giảm giá",
  HOAN_DOI_DIEM: "Hoàn điểm đã đổi",
  THU_HOI_CONG_DIEM: "Thu hồi điểm đã cộng",

  // Quyết toán COD, Giao vận & Xử lý hàng hoàn lỗi
  TIEN_MAT: "Tiền mặt",
  CHUYEN_KHOAN: "Chuyển khoản ngân hàng",
  VIETQR_SHOP_TAI_CUA: "COD - VietQR khi nhận",
  CHO_THU_NGAN_XAC_NHAN: "Chờ thu ngân xác nhận",
  DA_QUYET_TOAN: "Đã quyết toán",
  TU_CHOI: "Từ chối — yêu cầu nộp lại",
  CHO_XU_LY_LOI: "Chờ xử lý hàng lỗi",
  PHUC_HOI_TON_KHO: "Đã sửa & nhập lại kho bán",
  DA_THANH_LY: "Đã thanh lý",
  DA_XUAT_HUY: "Đã xuất hủy",
  HEN_LAI: "Hẹn giao lại",
  HOAN_TRA: "Hoàn trả về kho",
  KHONG_NGHE_MAY: "Khách không nghe máy",
  HEN_GIAO_LAI: "Khách hẹn giao lại",
  SAI_DIA_CHI: "Sai địa chỉ giao hàng",
  TU_CHOI_NHAN: "Khách từ chối nhận hàng",

  // Phiếu Thu / Chi két ca POS
  THU: "Phiếu thu két",
  CHI: "Phiếu chi két",
  BO_SUNG_TIEN_LE: "Tiếp tiền lẻ đầu/giữa ca",
  NOP_KET_TONG: "Rút nộp két tổng",
  HOAN_TIEN_TRA_HANG: "Hoàn tiền mặt trả hàng",
  CHI_VAN_HANH: "Chi vặt vận hành",
  CASH: "Tiền mặt tại quầy",
  QR: "VietQR tại quầy", 
  POINTS: "Thanh toán bằng điểm thưởng",

  // Đơn vị vận chuyển 3PL & Vùng phí ship
  NOI_TINH: "Nội tỉnh",
  LIEN_TINH: "Liên tỉnh",
  TOAN_QUOC: "Toàn quốc",
  NOI_THANH_DA_NANG: "Nội thành Đà Nẵng",
  CAN_VUNG_MIEN_TRUNG: "Miền Trung cận vùng",
  LIEN_MIEN: "Liên miền toàn quốc",

};

/**
 * Trả về chuỗi tiếng Việt có dấu tương ứng từ mã enum, nếu không tìm thấy sẽ giữ nguyên code.
 */
export function vnLabel(code: string | null | undefined): string {
  if (!code) return "";
  return VIETNAMESE_LABELS[code] ?? code;
}
