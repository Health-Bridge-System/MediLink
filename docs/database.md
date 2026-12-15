# MediLink database schema

MySQL 8.4, managed with Prisma (`backend/prisma/schema.prisma`). Migrations live in `backend/prisma/migrations`,
and `database/schema.sql` is the same schema as plain SQL (regenerate with `npm run db:sql`).

Conventions: every table has an integer primary key named `<table>_id`; foreign keys are named after the
table they point to; timestamps are `created_at` / `updated_at`; money is `DECIMAL(10,2)` in EGP.

## Entity overview

```mermaid
erDiagram
  STAFF ||--o{ USER_ACCOUNT : has
  PATIENT ||--o{ USER_ACCOUNT : has
  USER_ACCOUNT ||--o{ AUDIT_LOG : has
  PATIENT ||--o{ APPOINTMENT : has
  STAFF ||--o{ APPOINTMENT : has
  SERVICE ||--o{ APPOINTMENT : has
  PATIENT ||--o{ ORDERS : has
  APPOINTMENT ||--o{ ORDERS : has
  ORDERS ||--o{ ORDER_ITEM : has
  SERVICE ||--o{ ORDER_ITEM : has
  ORDER_ITEM ||--o{ LAB_RESULT : has
  ORDER_ITEM ||--o{ IMAGING_STUDY : has
  IMAGING_STUDY ||--o{ IMAGING_SERIES : has
  IMAGING_SERIES ||--o{ ANNOTATION : has
  STAFF ||--o{ ANNOTATION : has
  IMAGING_STUDY ||--o{ RADIOLOGY_REPORT : has
  PATIENT ||--o{ DIAGNOSIS : has
  ORDERS ||--o{ DIAGNOSIS : has
  PATIENT ||--o{ PRESCRIPTION : has
  PRESCRIPTION ||--o{ PRESCRIPTION_ITEM : has
  PATIENT ||--o{ INVOICE : has
  ORDERS ||--o{ INVOICE : has
  INVOICE ||--o{ INVOICE_ITEM : has
  ORDER_ITEM ||--o{ INVOICE_ITEM : has
  INVOICE ||--o{ PAYMENT : has
  ORDER_ITEM ||--o{ CDSS_ALERT : has
  IMAGING_STUDY ||--o{ CDSS_RESULT : has
  ORDERS ||--o{ HL7_MESSAGE : has
  PATIENT ||--o{ HL7_MESSAGE : has
```

## People and access

### `patient`

| Column | Type | Null | Notes |
|---|---|---|---|
| `patient_id` | Int | no | PK, default autoincrement() |
| `full_name` | VarChar(120) | no |  |
| `national_id` | VarChar(20) | no | unique, FK |
| `birth_date` | Date | no |  |
| `gender` | ENUM (MALE, FEMALE) | no |  |
| `phone` | VarChar(20) | yes |  |
| `email` | VarChar(120) | yes |  |
| `address` | VarChar(255) | yes |  |
| `created_at` | DateTime | no | default now() |
| `updated_at` | DateTime | no |  |

### `staff`

| Column | Type | Null | Notes |
|---|---|---|---|
| `staff_id` | Int | no | PK, default autoincrement() |
| `full_name` | VarChar(120) | no |  |
| `role` | ENUM (DOCTOR, LAB_TECH, RADIOLOGIST, RECEPTIONIST, ADMIN) | no |  |
| `specialty` | VarChar(80) | yes |  |
| `phone` | VarChar(20) | yes |  |
| `created_at` | DateTime | no | default now() |
| `updated_at` | DateTime | no |  |

### `user_account`

| Column | Type | Null | Notes |
|---|---|---|---|
| `user_id` | Int | no | PK, default autoincrement() |
| `username` | VarChar(50) | no | unique |
| `password_hash` | VarChar(255) | no |  |
| `role` | ENUM (ADMIN, DOCTOR, LAB_TECH, RADIOLOGIST, RECEPTIONIST, PATIENT) | no |  |
| `staff_id` | Int | yes | unique, FK |
| `patient_id` | Int | yes | unique, FK |
| `is_active` | Boolean | no | default true |
| `last_login` | DateTime | yes |  |
| `created_at` | DateTime | no | default now() |
| `updated_at` | DateTime | no |  |

### `audit_log`

| Column | Type | Null | Notes |
|---|---|---|---|
| `log_id` | BigInt | no | PK, default autoincrement() |
| `user_id` | Int | yes | FK |
| `action` | ENUM (LOGIN, VIEW, CREATE, UPDATE, DELETE) | no |  |
| `table_name` | VarChar(50) | no |  |
| `record_id` | Int | yes | FK |
| `logged_at` | DateTime | no | default now() |

## Catalogue

### `service`

| Column | Type | Null | Notes |
|---|---|---|---|
| `service_id` | Int | no | PK, default autoincrement() |
| `name` | VarChar(100) | no | unique |
| `type` | ENUM (LAB, RADIOLOGY) | no |  |
| `modality` | VarChar(10) | yes |  |
| `price` | Decimal(10, 2) | no |  |
| `created_at` | DateTime | no | default now() |
| `updated_at` | DateTime | no |  |

## Clinical workflow

### `appointment`

| Column | Type | Null | Notes |
|---|---|---|---|
| `appointment_id` | Int | no | PK, default autoincrement() |
| `patient_id` | Int | no | FK |
| `staff_id` | Int | yes | FK |
| `service_id` | Int | yes | FK |
| `date_time` | DateTime | no |  |
| `status` | ENUM (SCHEDULED, CHECKED_IN, COMPLETED, CANCELLED, NO_SHOW) | no | default SCHEDULED |
| `notes` | VarChar(255) | yes |  |
| `created_at` | DateTime | no | default now() |
| `updated_at` | DateTime | no |  |

### `orders`

| Column | Type | Null | Notes |
|---|---|---|---|
| `order_id` | Int | no | PK, default autoincrement() |
| `patient_id` | Int | no | FK |
| `doctor_id` | Int | no | FK |
| `appointment_id` | Int | yes | unique, FK |
| `order_date` | DateTime | no | default now() |
| `priority` | ENUM (ROUTINE, URGENT, STAT) | no | default ROUTINE |
| `status` | ENUM (ORDERED, IN_PROGRESS, COMPLETED, CANCELLED) | no | default ORDERED |
| `created_at` | DateTime | no | default now() |
| `updated_at` | DateTime | no |  |

### `order_item`

| Column | Type | Null | Notes |
|---|---|---|---|
| `item_id` | Int | no | PK, default autoincrement() |
| `order_id` | Int | no | FK |
| `service_id` | Int | no | FK |
| `performed_by` | Int | yes |  |
| `status` | ENUM (ORDERED, IN_PROGRESS, COMPLETED, CANCELLED) | no | default ORDERED |
| `completed_at` | DateTime | yes |  |
| `created_at` | DateTime | no | default now() |
| `updated_at` | DateTime | no |  |

### `diagnosis`

| Column | Type | Null | Notes |
|---|---|---|---|
| `diagnosis_id` | Int | no | PK, default autoincrement() |
| `patient_id` | Int | no | FK |
| `doctor_id` | Int | no | FK |
| `order_id` | Int | yes | FK |
| `icd10_code` | VarChar(10) | no |  |
| `description` | VarChar(255) | yes |  |
| `diagnosed_at` | Date | no |  |
| `created_at` | DateTime | no | default now() |

### `prescription`

| Column | Type | Null | Notes |
|---|---|---|---|
| `prescription_id` | Int | no | PK, default autoincrement() |
| `patient_id` | Int | no | FK |
| `doctor_id` | Int | no | FK |
| `issue_date` | Date | no |  |
| `notes` | Text | yes |  |
| `created_at` | DateTime | no | default now() |
| `updated_at` | DateTime | no |  |

### `prescription_item`

| Column | Type | Null | Notes |
|---|---|---|---|
| `prescription_item_id` | Int | no | PK, default autoincrement() |
| `prescription_id` | Int | no | FK |
| `drug_name` | VarChar(100) | no |  |
| `dose` | VarChar(50) | yes |  |
| `frequency` | VarChar(50) | yes |  |
| `duration_days` | Int | yes |  |

## Laboratory

### `lab_result`

| Column | Type | Null | Notes |
|---|---|---|---|
| `result_id` | Int | no | PK, default autoincrement() |
| `item_id` | Int | no | FK |
| `test_name` | VarChar(80) | no |  |
| `value` | VarChar(40) | no |  |
| `unit` | VarChar(20) | yes |  |
| `normal_range` | VarChar(40) | yes |  |
| `flag` | ENUM (NORMAL, HIGH, LOW, CRITICAL) | no | default NORMAL |
| `created_at` | DateTime | no | default now() |

## Imaging

### `imaging_study`

| Column | Type | Null | Notes |
|---|---|---|---|
| `study_id` | Int | no | PK, default autoincrement() |
| `item_id` | Int | no | unique, FK |
| `dicom_study_uid` | VarChar(128) | no | unique |
| `image_path` | VarChar(255) | yes |  |
| `performed_at` | DateTime | yes |  |
| `created_at` | DateTime | no | default now() |
| `updated_at` | DateTime | no |  |

### `imaging_series`

| Column | Type | Null | Notes |
|---|---|---|---|
| `series_id` | Int | no | PK, default autoincrement() |
| `study_id` | Int | no | FK |
| `series_uid` | VarChar(128) | no | unique |
| `modality` | VarChar(10) | yes |  |
| `body_part` | VarChar(50) | yes |  |
| `description` | VarChar(255) | yes |  |
| `num_instances` | Int | yes |  |
| `storage_path` | VarChar(255) | yes |  |

### `annotation`

| Column | Type | Null | Notes |
|---|---|---|---|
| `annotation_id` | Int | no | PK, default autoincrement() |
| `series_id` | Int | no | FK |
| `instance_uid` | VarChar(128) | yes |  |
| `staff_id` | Int | no | FK |
| `type` | ENUM (LENGTH, ANGLE, ROI, ARROW, TEXT) | no |  |
| `geometry` | Json | no |  |
| `note` | Text | yes |  |
| `created_at` | DateTime | no | default now() |

### `radiology_report`

| Column | Type | Null | Notes |
|---|---|---|---|
| `report_id` | Int | no | PK, default autoincrement() |
| `study_id` | Int | no | unique, FK |
| `radiologist_id` | Int | no | FK |
| `findings` | Text | yes |  |
| `impression` | Text | yes |  |
| `status` | ENUM (DRAFT, FINAL) | no | default DRAFT |
| `signed_at` | DateTime | yes |  |
| `created_at` | DateTime | no | default now() |
| `updated_at` | DateTime | no |  |

## Decision support

### `cdss_alert`

| Column | Type | Null | Notes |
|---|---|---|---|
| `alert_id` | Int | no | PK, default autoincrement() |
| `item_id` | Int | no | FK |
| `severity` | ENUM (LOW, MEDIUM, HIGH, CRITICAL) | no |  |
| `message` | VarChar(255) | no |  |
| `created_at` | DateTime | no | default now() |

### `cdss_result`

| Column | Type | Null | Notes |
|---|---|---|---|
| `cdss_result_id` | Int | no | PK, default autoincrement() |
| `study_id` | Int | no | FK |
| `model_name` | VarChar(100) | no |  |
| `prediction` | VarChar(100) | no |  |
| `confidence` | Decimal(5, 4) | yes |  |
| `heatmap_path` | VarChar(255) | yes |  |
| `details` | Json | yes |  |
| `reviewed_by` | Int | yes |  |
| `review_status` | ENUM (PENDING, ACCEPTED, REJECTED) | no | default PENDING |
| `created_at` | DateTime | no | default now() |

## Billing

### `invoice`

| Column | Type | Null | Notes |
|---|---|---|---|
| `invoice_id` | Int | no | PK, default autoincrement() |
| `patient_id` | Int | no | FK |
| `order_id` | Int | no | unique, FK |
| `total` | Decimal(10, 2) | no |  |
| `payment_status` | ENUM (UNPAID, PARTIAL, PAID) | no | default UNPAID |
| `created_at` | DateTime | no | default now() |
| `updated_at` | DateTime | no |  |

### `invoice_item`

| Column | Type | Null | Notes |
|---|---|---|---|
| `invoice_item_id` | Int | no | PK, default autoincrement() |
| `invoice_id` | Int | no | FK |
| `order_item_id` | Int | no | unique, FK |
| `price` | Decimal(10, 2) | no |  |
| `icd10_code` | VarChar(10) | yes |  |

### `payment`

| Column | Type | Null | Notes |
|---|---|---|---|
| `payment_id` | Int | no | PK, default autoincrement() |
| `invoice_id` | Int | no | FK |
| `amount` | Decimal(10, 2) | no |  |
| `method` | ENUM (CASH, CARD, INSURANCE) | no |  |
| `paid_at` | DateTime | no | default now() |

## Interoperability

### `hl7_message`

| Column | Type | Null | Notes |
|---|---|---|---|
| `message_id` | Int | no | PK, default autoincrement() |
| `order_id` | Int | yes | FK |
| `patient_id` | Int | yes | FK |
| `message_type` | VarChar(20) | no |  |
| `direction` | ENUM (OUTBOUND, INBOUND) | no |  |
| `status` | ENUM (QUEUED, SENT, ACKED, FAILED) | no | default QUEUED |
| `control_id` | VarChar(50) | no | unique, FK |
| `raw_message` | Text | no |  |
| `ack_code` | ENUM (AA, AE, AR) | yes |  |
| `error` | VarChar(255) | yes |  |
| `sent_at` | DateTime | yes |  |
| `created_at` | DateTime | no | default now() |
