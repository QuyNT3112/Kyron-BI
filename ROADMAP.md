# KYRON BI — Implementation Roadmap (Next Steps)

> **Last Updated:** 2026-12-07  
> **Repository:** `C:\Users\Admin\.gemini\antigravity\scratch\kyron-bi`

Tài liệu này mô tả kế hoạch chi tiết các bước tiếp theo để hoàn thiện toàn bộ các hạng mục còn lại của **KYRON BI** theo Master Prompt.

---

## Tổng quan trạng thái hiện tại

- **Đã hoàn thành & kiểm thử:** Kiến trúc 3 tầng (`apps/web`, `apps/api`, `apps/bi-engine`), Auth JWT + RBAC, Workspaces/Projects CRUD, File Ingestion (CSV/XLSX/XLS/JSON/XML/Parquet/PDF tables), Polars ETL (20+ phép biến đổi + Undo/Redo + AI cleaning), DuckDB + Arrow query engine, Semantic Layer, ECharts + AG Grid, Dashboard Studio kéo thả, AI NL-to-SQL + Ollama/fallback, Forecasting & Anomaly Detection, Export (CSV/XLSX/PDF/PNG), Banking Synthetic Demo, và Power BI Inspector.
- **Cần hoàn thiện tiếp:** Nâng cấp UI Visualization & ER Canvas, hoàn thiện 9/10 Banking Templates còn lại, chuyển sang PostgreSQL 17 + Migrations, Scheduler/SMTP Alerts, Frontend Unit Tests, và Performance Benchmarks.

---

## Giai đoạn A — Trải nghiệm BI, Visualization & Data Modeling (Ưu tiên cao)

### A.1. Mở rộng Visualization Engine
- **Tệp mục tiêu:** `apps/web/src/components/charts/EChartRenderer.tsx`, `apps/web/src/pages/DashboardStudioView.tsx`
- **Công việc:**
  - Bổ sung biểu đồ: **Waterfall**, **Histogram**, **Boxplot**, **Heatmap**, **Bubble Chart**, **Scorecard**, và **Matrix / Pivot Table** đa cấp.
  - Bổ sung bảng cấu hình thuộc tính visual (Properties Panel): bảng màu tùy chỉnh, bật/tắt legend, data labels, reference lines / thresholds, sắp xếp, và export **SVG**.
- **Tiêu chí nghiệm thu:** Tất cả loại biểu đồ render từ dữ liệu DuckDB thật, không lỗi TypeScript/runtime, export được PNG/SVG.

### A.2. Canvas kéo-thả Data Modeling & Giao diện RLS/CLS
- **Tệp mục tiêu:** `apps/web/src/pages/DataModelView.tsx`
- **Công việc:**
  - Xây dựng canvas sơ đồ ER trực quan: kéo vị trí các bảng, kéo từ cột nguồn sang cột đích để tạo quan hệ, hiển thị đường nối kèm cardinality (`1:1`, `1:N`, `N:M`) và filter direction.
  - Bổ sung UI cấu hình **Row-Level Security (RLS)** và **Column-Level Security (CLS)** theo role để đồng bộ với `SemanticModel.rlsPoliciesJson`.
- **Tiêu chí nghiệm thu:** Tạo/xóa quan hệ bằng thao tác trực quan trên canvas, lưu vào PostgreSQL và truy vấn liên bảng thành công qua Semantic Layer.

### A.3. Hoàn thiện 10/10 Banking & Financial BI Templates
- **Tệp mục tiêu:** `apps/bi-engine/app/services/banking_samples.py`
- **Công việc:**
  - Hoàn thiện danh sách `visuals` và `filters` cho 9 template còn lại: *Branch Performance*, *Loan Portfolio Analysis*, *Deposit Analysis*, *Credit Risk & Scoring*, *Non-Performing Loans (NPL)*, *Customer Segmentation*, *Transaction Monitoring*, *Revenue & Profitability*, và *Liquidity & Financial Ratios*.
- **Tiêu chí nghiệm thu:** Cả 10 template đều mở được 1-click vào Dashboard Studio và hiển thị đầy đủ biểu đồ với dữ liệu `SYNTHETIC_DEMO`.

---

## Giai đoạn B — PostgreSQL Production, Migrations & Automation Scheduler

### B.1. Kết nối PostgreSQL 17 & TypeORM Migrations
- **Tệp mục tiêu:** `apps/api/src/app.module.ts`, `apps/api/src/migrations/`
- **Công việc:**
  - Khởi tạo database `kyron_bi` và user `kyron` trên PostgreSQL 17.
  - Tạo TypeORM migrations tường minh và tắt `synchronize: true` ở môi trường production.
- **Tiêu chí nghiệm thu:** Chạy `migration:run` thành công trên PostgreSQL 17, toàn bộ API hoạt động với Postgres.

### B.2. Automation Scheduler, Threshold Alerts & SMTP
- **Tệp mục tiêu:** `apps/api/src/modules/dashboards.controller.ts`, `apps/bi-engine/app/workers/celery_app.py`
- **Công việc:**
  - Tích hợp scheduler chạy cron job tự động làm mới dataset, chụp snapshot báo cáo định kỳ, và kiểm tra ngưỡng cảnh báo (threshold/anomaly alert).
  - Bổ sung gửi thông báo qua SMTP khi job hoàn tất hoặc gặp lỗi.
- **Tiêu chí nghiệm thu:** Job chạy tự động theo cron, ghi lịch sử `lastRunAt`, tạo `Notification` và gửi email thử nghiệm thành công.

---

## Giai đoạn C — Kiểm thử Frontend, Benchmark Hiệu năng & Nghiệm thu E2E

### C.1. Frontend Component & Interaction Tests
- **Tệp mục tiêu:** `apps/web/src/**/*.test.tsx`
- **Công việc:**
  - Cài đặt `@testing-library/react` và `@testing-library/jest-dom` cho Vitest.
  - Viết test cho `AuthScreen`, `EChartRenderer`, `DataPrepView` (undo/redo), và `DashboardStudioView` (thêm visual, cross-filter).
- **Tiêu chí nghiệm thu:** `npm test` trong `apps/web` pass 100%.

### C.2. Performance Benchmark Suite
- **Tệp mục tiêu:** `apps/bi-engine/tests/benchmark.py`, `TESTING.md`
- **Công việc:**
  - Đo hiệu năng ingest file 100k–500k dòng, tốc độ ETL Polars, truy vấn DuckDB đa luồng/concurrent, và thời gian phản hồi API.
  - Ghi lại cấu hình phần cứng, khối lượng dữ liệu và kết quả đo thực tế vào `TESTING.md`.

### C.3. Nghiệm thu toàn hệ thống trên Trình duyệt
- **Công việc:**
  - Khởi chạy đồng thời FastAPI (`:8000`), NestJS (`:4000` + PostgreSQL 17), và React (`:5173`).
  - Thực hiện đủ 15 bước End-to-End từ đăng ký tài khoản, upload file, ETL, modeling, tạo dashboard, hỏi AI, đến xuất báo cáo PDF/XLSX.
