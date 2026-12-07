# KYRON BI — Intelligence Beyond Data

> **Nền tảng Business Intelligence (BI) AI-Native** kết hợp chuẩn bị dữ liệu trực quan, mô hình hóa quan hệ, tầng ngữ nghĩa tập trung (Semantic Layer), trực quan hóa hiệu năng cao và trợ lý AI nội bộ (local-first).

---

## 1. Tổng quan kiến trúc

KYRON BI được thiết kế theo mô hình **2 Backend độc lập** nhằm tách biệt hoàn toàn lớp quản trị nghiệp vụ với lớp xử lý phân tích dữ liệu lớn:

```
┌─────────────────────────┐
│   React + TypeScript    │  (Apache ECharts, AG Grid, Drag & Drop Studio)
└───────────┬─────────────┘
            │ HTTPS / JWT / WebSocket (Socket.IO)
┌───────────▼─────────────┐
│   NestJS Application    │  (Auth, RBAC, Projects, Dashboards, Audit, Scheduler)
│   Backend (:4000)       │──────────► PostgreSQL / SQLite (Metadata)
└───────────┬─────────────┘
            │ Internal HTTP + X-Internal-Service-Token
┌───────────▼─────────────┐
│   FastAPI BI & AI       │  (Ingestion, Polars ETL, DuckDB + Arrow, Ollama AI)
│   Engine (:8000)        │──────────► Parquet Storage / DuckDB / Ollama
└─────────────────────────┘
```

---

## 2. Công nghệ sử dụng

| Tầng hệ thống | Công nghệ | Vai trò chính |
|---|---|---|
| **Frontend** | React 18, TypeScript, Vite, Tailwind CSS | Giao diện SaaS hiện đại, hỗ trợ Light/Dark theme & Simple/Advanced mode |
| **Biểu đồ & Bảng** | Apache ECharts, AG Grid, `react-grid-layout` | 20+ loại biểu đồ tương tác, bảng dữ liệu ảo hóa, Dashboard Studio kéo-thả |
| **State & Realtime** | Zustand, Axios, Socket.IO Client | Quản lý trạng thái ứng dụng và đồng bộ comment/dashboard theo thời gian thực |
| **Application API** | Node.js, NestJS, TypeORM, Passport JWT, `bcryptjs`, `nodemailer` | Xác thực, phân quyền RBAC, Audit Log, Scheduler Cron & cảnh báo SMTP |
| **BI & AI Engine** | Python 3.11, FastAPI, Pydantic, Uvicorn | API phân tích hiệu năng cao, Swagger/OpenAPI |
| **Xử lý & Truy vấn** | DuckDB, Polars, Apache Arrow, Parquet | Truy vấn SQL tốc độ cao trên dữ liệu cột, giao tiếp zero-copy qua Arrow |
| **Tài liệu & Export** | `openpyxl`, `xlrd`, `pdfplumber`, `reportlab`, `scipy`, `numpy` | Đọc Excel/PDF bảng, xuất CSV/XLSX/PDF, dự báo & phát hiện bất thường |
| **AI Nội bộ** | Ollama (mặc định `llama3.1:8b`) + Schema Heuristic Fallback | NL-to-SQL, tạo Dashboard tự động, gợi ý làm sạch dữ liệu |
| **Hạ tầng & CI** | Docker, Docker Compose, PostgreSQL, Redis, Celery, MinIO, GitHub Actions | Đóng gói container, hàng đợi tác vụ nền và CI tự động |

---

## 3. Các tính năng chính của dự án

1. **Quản lý Workspace & Project**: Tạo, đổi tên, nhân bản, lưu trữ, xóa Project; theo dõi hoạt động gần đây và thông báo.
2. **Kết nối & Nạp dữ liệu đa định dạng**: Upload CSV, TXT, TSV, XLSX, XLS, JSON, XML, Parquet, PDF (trích xuất bảng vector); kết nối SQLite, PostgreSQL, MySQL, MSSQL, REST API; tự động profiling kiểu dữ liệu, null, cardinality.
3. **Data Preparation / ETL Studio (Power Query-inspired)**: Hơn 20 phép biến đổi Polars (lọc, xóa trùng, xử lý null, tách/gộp cột, trích xuất ngày/chuỗi, cột tính toán, group/aggregate, join, append, pivot/unpivot...), hỗ trợ Undo/Redo, giữ nguyên dữ liệu gốc (`original.parquet`) và gợi ý làm sạch bằng AI.
4. **Data Modeling & Semantic Layer**: Canvas sơ đồ ER kéo-thả tạo quan hệ (`1:1`, `1:N`, `N:M`), tự động gợi ý quan hệ giữa các bảng, tạo bảng Date Dimension (`dim_date`), định nghĩa Measures dùng chung và chính sách Row-Level / Column-Level Security (RLS/CLS).
5. **Visualization Engine & Dashboard Studio**: 20 loại biểu đồ (KPI, Scorecard, Bar, Horizontal Bar, Stacked Bar, Line, Area, Pie, Donut, Waterfall, Histogram, Box Plot, Heatmap, Bubble, Treemap, Funnel, Gauge, Scatter, AG Grid Table, Matrix), kéo-thả/resize đa trang, cross-filtering, bookmarks, trình chiếu toàn màn hình, tùy biến màu sắc/target line và xuất PNG/SVG.
6. **AI BI Assistant & Predictive Analytics**:
   - Hỏi đáp dữ liệu bằng ngôn ngữ tự nhiên (**NL-to-SQL**) có kiểm duyệt SQL chỉ đọc.
   - Tạo cấu hình Dashboard tự động từ mô tả và tinh chỉnh hội thoại.
   - Phân tích tương quan, phát hiện bất thường (Z-score), dự báo chuỗi thời gian kèm khoảng tin cậy 95% CI, và mô phỏng What-If.
7. **Xuất báo cáo & Tự động hóa**: Xuất CSV, Excel (`.xlsx`), PDF (`.pdf`), PNG/SVG; lập lịch Cron làm mới dữ liệu, quét ngưỡng cảnh báo và gửi thông báo SMTP.
8. **Bảo mật & Cộng tác**: JWT + RBAC (`admin`, `analyst`, `viewer`), sandbox SQL chặn DDL/DML, Audit Trail, bình luận trên dashboard cập nhật realtime qua WebSocket.
9. **Banking & Financial BI + Power BI Interop**: Tích hợp 4 bộ dữ liệu mẫu tổng hợp (`SYNTHETIC_DEMO`) và 10 template ngành ngân hàng; hỗ trợ kiểm tra/chẩn đoán file Power BI (`.tmdl`, `.pbir`, `.pbit`, `.pbix`).

---

## 4. Điểm mạnh và Điểm yếu của dự án

### Điểm mạnh (Strengths)
- **Kiến trúc tách lớp rõ ràng, dễ mở rộng**: NestJS xử lý bảo mật/nghiệp vụ, FastAPI + DuckDB + Polars xử lý tính toán phân tích; tầng `AnalyticalEngine` tách rời giúp dễ bổ sung ClickHouse về sau.
- **Hiệu năng phân tích cao trên dữ liệu cột**: Sử dụng Parquet + Apache Arrow + DuckDB/Polars (đo thực tế với 100.000 dòng: ingest `49.29 ms`, ETL `26.65 ms`, truy vấn tổng hợp `51.30 ms`, 10 truy vấn đồng thời `174.83 ms`).
- **Local-first AI, không phụ thuộc API trả phí**: Hỗ trợ Ollama chạy LLM nội bộ và vẫn hoạt động bình thường nhờ cơ chế fallback theo schema khi Ollama offline.
- **Bảo mật truy vấn nhiều lớp**: Xác thực nội bộ giữa 2 backend, chặn SQL nguy hiểm, tắt truy cập file ngoài trong DuckDB, và áp dụng RLS/CLS tại tầng thực thi.
- **Kiểm thử tự động đầy đủ**: Đã có pytest (FastAPI), Jest (NestJS + Migrations), Vitest (React) và GitHub Actions CI.

### Điểm yếu & Giới hạn hiện tại (Weaknesses & Limitations)
- **PDF OCR & Power BI `.pbix` nhị phân**: Trích xuất bảng PDF chỉ hỗ trợ bảng vector (chưa tích hợp OCR cho PDF scan); trình đọc Power BI chưa giải mã được khối dữ liệu nhị phân độc quyền VertiPaq (`DataModel`) trong `.pbix`.
- **Phụ thuộc hạ tầng đầy đủ cho tác vụ nền nâng cao**: Khi chạy trực tiếp ở môi trường local chưa có Docker/Redis/SMTP, Celery chạy chế độ eager/in-memory và gửi email ở chế độ dry-run log; để chạy production đầy đủ cần dùng `docker-compose.yml`.
- **Chế độ Pivot/Matrix & Bản đồ địa lý**: Biểu đồ bản đồ địa lý (GeoJSON Choropleth) chưa tích hợp sẵn bộ bản đồ các quốc gia; Matrix hiện dùng AG Grid hiển thị dạng bảng phẳng có sắp xếp/lọc.
- **Data Modeling UI ở mức cơ bản**: Canvas ER hỗ trợ kéo vị trí và click nối cột tạo quan hệ, nhưng chưa có các tính năng nâng cao như auto-layout đồ thị phức tạp hay chỉnh sửa biểu thức DAX đầy đủ.

---

## 5. Khởi chạy nhanh

```bash
cp .env.example .env
docker compose up --build
```
- **Frontend**: `http://localhost:5173`
- **NestJS API & Swagger**: `http://localhost:4000/api/docs`
- **FastAPI BI Engine & OpenAPI**: `http://localhost:8000/docs`
