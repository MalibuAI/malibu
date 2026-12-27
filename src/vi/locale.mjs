/** Vietnamese: everything src/i18n and the build need besides text.json. */
export default {
  code: 'vi',
  dir: 'vi',
  ogLocale: 'vi_VN',
  name: 'Tiếng Việt',
  short: 'VI',
  menuLabel: 'Ngôn ngữ',
  mascot: '/images/brand/sea-lion-hero-vi.webp', // nón lá
  suggest: 'Xem trang này bằng tiếng Việt',
  suggestHome: 'Xem Malibu bằng tiếng Việt',
  suggestClose: 'Đóng',
  notice: 'Trang này là bản dịch tiếng Việt và chỉ mang tính tham khảo. Nếu có khác biệt, <a href="PAGE" hreflang="en" data-lang-switch>bản tiếng Anh</a> và <a href="/terms/">Điều khoản dịch vụ</a> bằng tiếng Anh được ưu tiên áp dụng. Console và tài liệu hiện vẫn bằng tiếng Anh.',
  // Wording that carries a model name, so new models need no new entry.
  patterns: [
    [/^Copy model ID (.+)$/, 'Sao chép ID model $1'],
    [/^View (.+) details$/, 'Xem chi tiết $1'],
    [/^Code (.+) will be checked at monthly or annual checkout \(not the (\$\{\d+\}) trial\)\.$/, 'Mã $1 sẽ được kiểm tra khi thanh toán gói tháng hoặc gói năm (không áp dụng cho bản dùng thử $2).'],
    // Demo chat result line: any of first-token time, token count and speed.
    [/^(No visible reply returned \()?((?:First token \{\d+\}m?s|\{\d+\} (?:output )?tokens|\{\d+\} tok\/s)(?: \| (?:\{\d+\} (?:output )?tokens|\{\d+\} tok\/s))*)(?:\)\.)?$/, (_, empty, stats) => {
      const vi = stats.replace(/First token (\{\d+\}m?s)/, 'Token đầu tiên $1').replace(/(\{\d+\}) output tokens/, '$1 token đầu ra').replace(/(\{\d+\}) tokens/, '$1 token');
      return empty ? `Không có câu trả lời hiển thị nào (${vi}).` : vi;
    }],
    [/^([^A-Za-z]*\{\d+\})M$/, '$1 triệu'],
    [/^([^A-Za-z]*\{\d+\})B$/, '$1 tỷ'],
    [/^([^A-Za-z]*\{\d+\})T$/, '$1 nghìn tỷ'],
  ],
};
