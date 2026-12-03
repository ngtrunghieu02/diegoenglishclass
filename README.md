# Diego English Sổ Lớp

Website quản lý lớp, lịch dạy, điểm danh và học phí. Kỳ thu theo cột **Tháng** trong tệp NXHS, còn lịch dạy theo ngày học thực tế.

Kho công khai chứa mã nguồn. Hồ sơ học sinh, dữ liệu học phí và tệp NXHS được quản lý riêng.

## Build

1. Tạo `.openai/hosting.json` từ `.openai/hosting.example.json` và điền mã Site riêng tư.
2. Chạy `python sync/build.py` để tạo Worker tại `dist/server/index.js`.
3. Triển khai lên Site riêng tư có R2 binding `BUCKET`. Các đường dẫn đồng bộ yêu cầu cơ chế xác thực của Site riêng tư.

## Nguồn NXHS

`sync/parse_nxhs.py` dùng `openpyxl` để chuyển tệp Excel thành JSON. Chạy script với đường dẫn tệp và thời điểm sửa đổi từ Drive theo định dạng ISO 8601. Tác vụ đồng bộ được cấp quyền gửi JSON đến `/api/nxhs` trên Site riêng tư. Giữ tệp nguồn, JSON và thông tin xác thực ngoài Git.
