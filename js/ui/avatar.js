import { esc } from "../utils.js";

export const DEFAULT_AVATAR_PATH = "./assets/icons/default-avatar.svg";

const DEFAULT_AVATAR_SVG = `<svg class="av-svg" viewBox="0 0 128 128" aria-hidden="true" focusable="false">
  <rect width="128" height="128" rx="64" fill="var(--sf2)"/>
  <circle cx="64" cy="48" r="20" fill="var(--ac)"/>
  <path d="M28 108c4-20 18-32 36-32s32 12 36 32" fill="var(--ac)"/>
</svg>`;

export function getAdminAvatarSrc(admin) {
  const custom = admin && typeof admin.avatar === "string" ? admin.avatar.trim() : "";
  return custom || DEFAULT_AVATAR_PATH;
}

export function renderDefaultAvatarSvg() {
  return DEFAULT_AVATAR_SVG;
}

/**
 * Hiển thị avatar đồng nhất toàn hệ thống:
 * - Khi Admin chưa đổi avatar: render trực tiếp SVG tối giản chuẩn giao diện CHAYGO.ORDER (luôn sắc nét, không bao giờ lỗi 404).
 * - Khi Admin đã tải ảnh cá nhân: render ảnh đã lưu với tự động fallback về avatar mặc định nếu ảnh lỗi.
 */
export function renderAdminAvatar(admin, sizeClass = "sm") {
  const custom = admin && typeof admin.avatar === "string" ? admin.avatar.trim() : "";
  const label = admin?.n ? `Avatar ${admin.n}` : "Avatar quản trị viên";
  if (!custom) {
    return `<span class="av-wrap ${esc(sizeClass)}" role="img" aria-label="${esc(label)}">${DEFAULT_AVATAR_SVG}</span>`;
  }
  return `<span class="av-wrap ${esc(sizeClass)}"><img class="av-img" src="${esc(
    custom
  )}" alt="${esc(label)}" onerror="this.onerror=null;this.src='${DEFAULT_AVATAR_PATH}';"></span>`;
}

/**
 * Đọc ảnh từ thiết bị, căn giữa cắt vuông 256x256 và nén gọn để xem trước & lưu ổn định.
 */
export function processAvatarImageFile(file) {
  return new Promise((resolve, reject) => {
    if (!file) return reject(new Error("Chưa chọn tệp ảnh."));
    if (!String(file.type || "").startsWith("image/")) {
      return reject(new Error("Vui lòng chọn tệp hình ảnh (JPG, PNG, WebP...)."));
    }
    if (file.size > 8 * 1024 * 1024) {
      return reject(new Error("Ảnh quá lớn (tối đa 8MB)."));
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Không thể đọc tệp ảnh."));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Tệp ảnh không hợp lệ hoặc bị hỏng."));
      img.onload = () => {
        try {
          const size = 256;
          const canvas = document.createElement("canvas");
          canvas.width = size;
          canvas.height = size;
          const ctx = canvas.getContext("2d");
          ctx.fillStyle = "#F1EFE8";
          ctx.fillRect(0, 0, size, size);

          const minSide = Math.min(img.naturalWidth || img.width, img.naturalHeight || img.height);
          const sx = ((img.naturalWidth || img.width) - minSide) / 2;
          const sy = ((img.naturalHeight || img.height) - minSide) / 2;
          ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);

          let out = canvas.toDataURL("image/webp", 0.84);
          if (!out.startsWith("data:image/webp")) {
            out = canvas.toDataURL("image/jpeg", 0.85);
          }
          resolve(out);
        } catch (err) {
          reject(new Error("Không thể xử lý ảnh đại diện."));
        }
      };
      img.src = String(reader.result || "");
    };
    reader.readAsDataURL(file);
  });
}
