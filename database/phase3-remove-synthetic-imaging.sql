-- MediLink Phase 3 one-time cleanup.
-- Removes the old demo-only imaging studies, fake imaging CDSS predictions,
-- measurements and reports, while keeping patients, orders, lab results,
-- billing, appointments and other Phase 2 data.
--
-- Run only after backing up your database. This intentionally resets every
-- existing radiology order item to the open worklist so real DICOM can be uploaded.

START TRANSACTION;

DELETE FROM cdss_result;
DELETE FROM annotation;
DELETE FROM radiology_report;
DELETE FROM imaging_series;
DELETE FROM imaging_study;

UPDATE order_item oi
JOIN service s ON s.service_id = oi.service_id
SET
  oi.status = 'ORDERED',
  oi.completed_at = NULL,
  oi.performed_by = NULL
WHERE s.type = 'RADIOLOGY'
  AND oi.status = 'IN_PROGRESS';

UPDATE orders o
SET o.status = CASE
  WHEN EXISTS (
    SELECT 1 FROM order_item oi
    WHERE oi.order_id = o.order_id AND oi.status = 'ORDERED'
  ) THEN 'ORDERED'
  WHEN EXISTS (
    SELECT 1 FROM order_item oi
    WHERE oi.order_id = o.order_id AND oi.status = 'IN_PROGRESS'
  ) THEN 'IN_PROGRESS'
  ELSE 'COMPLETED'
END
WHERE EXISTS (
  SELECT 1
  FROM order_item oi
  JOIN service s ON s.service_id = oi.service_id
  WHERE oi.order_id = o.order_id
    AND s.type = 'RADIOLOGY'
    AND oi.status IN ('ORDERED', 'IN_PROGRESS')
);

COMMIT;
