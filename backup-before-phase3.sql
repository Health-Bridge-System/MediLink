-- MySQL dump 10.13  Distrib 8.4.13, for Linux (x86_64)
--
-- Host: localhost    Database: medilink
-- ------------------------------------------------------
-- Server version	8.4.13

/*!40101 SET @OLD_CHARACTER_SET_CLIENT=@@CHARACTER_SET_CLIENT */;
/*!40101 SET @OLD_CHARACTER_SET_RESULTS=@@CHARACTER_SET_RESULTS */;
/*!40101 SET @OLD_COLLATION_CONNECTION=@@COLLATION_CONNECTION */;
/*!50503 SET NAMES utf8mb4 */;
/*!40103 SET @OLD_TIME_ZONE=@@TIME_ZONE */;
/*!40103 SET TIME_ZONE='+00:00' */;
/*!40014 SET @OLD_UNIQUE_CHECKS=@@UNIQUE_CHECKS, UNIQUE_CHECKS=0 */;
/*!40014 SET @OLD_FOREIGN_KEY_CHECKS=@@FOREIGN_KEY_CHECKS, FOREIGN_KEY_CHECKS=0 */;
/*!40101 SET @OLD_SQL_MODE=@@SQL_MODE, SQL_MODE='NO_AUTO_VALUE_ON_ZERO' */;
/*!40111 SET @OLD_SQL_NOTES=@@SQL_NOTES, SQL_NOTES=0 */;

--
-- Table structure for table `_prisma_migrations`
--

DROP TABLE IF EXISTS `_prisma_migrations`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `_prisma_migrations` (
  `id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `checksum` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `finished_at` datetime(3) DEFAULT NULL,
  `migration_name` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `logs` text COLLATE utf8mb4_unicode_ci,
  `rolled_back_at` datetime(3) DEFAULT NULL,
  `started_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `applied_steps_count` int unsigned NOT NULL DEFAULT '0',
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `_prisma_migrations`
--

LOCK TABLES `_prisma_migrations` WRITE;
/*!40000 ALTER TABLE `_prisma_migrations` DISABLE KEYS */;
INSERT INTO `_prisma_migrations` VALUES ('8b63aef5-cf95-4071-84ec-75029071b9f5','def0ea98e941f767dda1e1386d6d1171ac3a2b2d51d2e37d1e912c4ef2cfab12','2026-11-25 16:21:55.512','20261104001652_init_erd',NULL,NULL,'2026-11-25 16:17:47.838',1);
/*!40000 ALTER TABLE `_prisma_migrations` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `annotation`
--

DROP TABLE IF EXISTS `annotation`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `annotation` (
  `annotation_id` int NOT NULL AUTO_INCREMENT,
  `series_id` int NOT NULL,
  `instance_uid` varchar(128) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `staff_id` int NOT NULL,
  `type` enum('LENGTH','ANGLE','ROI','ARROW','TEXT') COLLATE utf8mb4_unicode_ci NOT NULL,
  `geometry` json NOT NULL,
  `note` text COLLATE utf8mb4_unicode_ci,
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`annotation_id`),
  KEY `annotation_series_id_fkey` (`series_id`),
  KEY `annotation_staff_id_fkey` (`staff_id`),
  CONSTRAINT `annotation_series_id_fkey` FOREIGN KEY (`series_id`) REFERENCES `imaging_series` (`series_id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `annotation_staff_id_fkey` FOREIGN KEY (`staff_id`) REFERENCES `staff` (`staff_id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `annotation`
--

LOCK TABLES `annotation` WRITE;
/*!40000 ALTER TABLE `annotation` DISABLE KEYS */;
/*!40000 ALTER TABLE `annotation` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `appointment`
--

DROP TABLE IF EXISTS `appointment`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `appointment` (
  `appointment_id` int NOT NULL AUTO_INCREMENT,
  `patient_id` int NOT NULL,
  `staff_id` int DEFAULT NULL,
  `service_id` int DEFAULT NULL,
  `date_time` datetime(3) NOT NULL,
  `status` enum('SCHEDULED','CHECKED_IN','COMPLETED','CANCELLED','NO_SHOW') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'SCHEDULED',
  `notes` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` datetime(3) NOT NULL,
  PRIMARY KEY (`appointment_id`),
  KEY `appointment_staff_id_date_time_idx` (`staff_id`,`date_time`),
  KEY `appointment_patient_id_fkey` (`patient_id`),
  KEY `appointment_service_id_fkey` (`service_id`),
  CONSTRAINT `appointment_patient_id_fkey` FOREIGN KEY (`patient_id`) REFERENCES `patient` (`patient_id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `appointment_service_id_fkey` FOREIGN KEY (`service_id`) REFERENCES `service` (`service_id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `appointment_staff_id_fkey` FOREIGN KEY (`staff_id`) REFERENCES `staff` (`staff_id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=3 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `appointment`
--

LOCK TABLES `appointment` WRITE;
/*!40000 ALTER TABLE `appointment` DISABLE KEYS */;
INSERT INTO `appointment` VALUES (1,6,NULL,2,'2026-11-27 14:35:00.000','CANCELLED',NULL,'2026-11-25 23:32:26.611','2026-11-26 00:18:22.338'),(2,8,3,2,'2026-12-01 17:24:00.000','SCHEDULED',NULL,'2026-11-26 00:22:31.318','2026-11-26 00:22:31.318');
/*!40000 ALTER TABLE `appointment` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `audit_log`
--

DROP TABLE IF EXISTS `audit_log`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `audit_log` (
  `log_id` bigint NOT NULL AUTO_INCREMENT,
  `user_id` int DEFAULT NULL,
  `action` enum('LOGIN','VIEW','CREATE','UPDATE','DELETE') COLLATE utf8mb4_unicode_ci NOT NULL,
  `table_name` varchar(50) COLLATE utf8mb4_unicode_ci NOT NULL,
  `record_id` int DEFAULT NULL,
  `logged_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`log_id`),
  KEY `audit_log_table_name_record_id_idx` (`table_name`,`record_id`),
  KEY `audit_log_user_id_fkey` (`user_id`),
  CONSTRAINT `audit_log_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `user_account` (`user_id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=55 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `audit_log`
--

LOCK TABLES `audit_log` WRITE;
/*!40000 ALTER TABLE `audit_log` DISABLE KEYS */;
INSERT INTO `audit_log` VALUES (1,2,'LOGIN','user_account',2,'2026-11-25 20:36:42.248'),(2,3,'LOGIN','user_account',3,'2026-11-25 20:36:42.786'),(3,8,'LOGIN','user_account',8,'2026-11-25 20:36:43.302'),(4,1,'LOGIN','user_account',1,'2026-11-25 20:36:43.546'),(5,3,'LOGIN','user_account',3,'2026-11-25 20:36:44.021'),(6,1,'LOGIN','user_account',1,'2026-11-25 20:36:44.629'),(7,8,'LOGIN','user_account',8,'2026-11-25 20:36:44.839'),(8,8,'VIEW','patient',1,'2026-11-25 20:36:44.877'),(9,7,'LOGIN','user_account',7,'2026-11-25 20:36:45.319'),(10,2,'LOGIN','user_account',2,'2026-11-25 20:36:47.302'),(11,3,'LOGIN','user_account',3,'2026-11-25 20:36:47.899'),(12,5,'LOGIN','user_account',5,'2026-11-25 20:36:49.962'),(13,7,'LOGIN','user_account',7,'2026-11-25 20:36:50.223'),(14,8,'LOGIN','user_account',8,'2026-11-25 20:36:50.470'),(15,5,'CREATE','orders',1,'2026-11-25 20:36:51.973'),(16,7,'CREATE','imaging_study',1,'2026-11-25 20:36:53.129'),(17,7,'UPDATE','cdss_result',1,'2026-11-25 20:36:53.385'),(18,7,'UPDATE','radiology_report',1,'2026-11-25 20:36:53.732'),(19,7,'UPDATE','radiology_report',1,'2026-11-25 20:36:54.732'),(20,4,'LOGIN','user_account',4,'2026-11-25 20:36:56.329'),(21,6,'LOGIN','user_account',6,'2026-11-25 20:36:56.663'),(22,1,'LOGIN','user_account',1,'2026-11-25 20:36:56.851'),(23,4,'CREATE','orders',2,'2026-11-25 20:36:57.880'),(24,6,'UPDATE','order_item',2,'2026-11-25 20:36:58.311'),(25,6,'CREATE','lab_result',2,'2026-11-25 20:36:59.979'),(26,6,'LOGIN','user_account',6,'2026-11-25 20:37:00.509'),(27,7,'LOGIN','user_account',7,'2026-11-25 21:22:09.740'),(28,7,'LOGIN','user_account',7,'2026-11-25 21:22:56.110'),(29,8,'LOGIN','user_account',8,'2026-11-25 21:27:00.974'),(30,8,'VIEW','patient',1,'2026-11-25 21:27:01.154'),(31,7,'LOGIN','user_account',7,'2026-11-25 21:27:37.221'),(32,1,'LOGIN','user_account',1,'2026-11-25 22:37:33.782'),(33,1,'CREATE','patient',6,'2026-11-25 22:42:05.488'),(34,1,'LOGIN','user_account',1,'2026-11-25 23:28:04.969'),(35,1,'CREATE','appointment',1,'2026-11-25 23:32:29.579'),(36,1,'LOGIN','user_account',1,'2026-11-26 00:17:56.121'),(37,1,'UPDATE','appointment',1,'2026-11-26 00:18:22.848'),(38,1,'CREATE','patient',8,'2026-11-26 00:21:04.278'),(39,1,'CREATE','appointment',2,'2026-11-26 00:22:32.737'),(40,3,'LOGIN','user_account',3,'2026-11-26 00:57:15.421'),(41,2,'LOGIN','user_account',2,'2026-11-26 09:20:19.652'),(42,5,'LOGIN','user_account',5,'2026-11-26 09:22:37.564'),(43,5,'VIEW','patient',8,'2026-11-26 09:23:38.848'),(44,5,'CREATE','orders',3,'2026-11-26 09:24:57.796'),(45,6,'LOGIN','user_account',6,'2026-11-26 09:27:49.578'),(46,5,'LOGIN','user_account',5,'2026-11-26 09:29:16.184'),(47,5,'CREATE','orders',4,'2026-11-26 09:29:42.448'),(48,6,'LOGIN','user_account',6,'2026-11-26 09:29:57.021'),(49,6,'UPDATE','order_item',4,'2026-11-26 09:30:39.314'),(50,7,'LOGIN','user_account',7,'2026-11-26 09:32:24.240'),(51,8,'LOGIN','user_account',8,'2026-11-26 09:35:20.416'),(52,8,'VIEW','patient',1,'2026-11-26 09:35:25.349'),(53,8,'VIEW','patient',1,'2026-11-26 09:35:25.443'),(54,6,'LOGIN','user_account',6,'2026-11-26 09:48:26.703');
/*!40000 ALTER TABLE `audit_log` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `cdss_alert`
--

DROP TABLE IF EXISTS `cdss_alert`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `cdss_alert` (
  `alert_id` int NOT NULL AUTO_INCREMENT,
  `item_id` int NOT NULL,
  `severity` enum('LOW','MEDIUM','HIGH','CRITICAL') COLLATE utf8mb4_unicode_ci NOT NULL,
  `message` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`alert_id`),
  KEY `cdss_alert_item_id_fkey` (`item_id`),
  CONSTRAINT `cdss_alert_item_id_fkey` FOREIGN KEY (`item_id`) REFERENCES `order_item` (`item_id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=3 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `cdss_alert`
--

LOCK TABLES `cdss_alert` WRITE;
/*!40000 ALTER TABLE `cdss_alert` DISABLE KEYS */;
INSERT INTO `cdss_alert` VALUES (1,2,'CRITICAL','Critical value: Potassium 6.9 mmol/L (ref 3.5-5.1). Notify the ordering physician now.','2026-11-25 20:36:58.569'),(2,4,'MEDIUM','Possible duplicate: Basic Metabolic Panel was already ordered 13h ago (order #2).','2026-11-26 09:29:40.247');
/*!40000 ALTER TABLE `cdss_alert` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `cdss_result`
--

DROP TABLE IF EXISTS `cdss_result`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `cdss_result` (
  `cdss_result_id` int NOT NULL AUTO_INCREMENT,
  `study_id` int NOT NULL,
  `model_name` varchar(100) COLLATE utf8mb4_unicode_ci NOT NULL,
  `prediction` varchar(100) COLLATE utf8mb4_unicode_ci NOT NULL,
  `confidence` decimal(5,4) DEFAULT NULL,
  `heatmap_path` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `details` json DEFAULT NULL,
  `reviewed_by` int DEFAULT NULL,
  `review_status` enum('PENDING','ACCEPTED','REJECTED') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'PENDING',
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`cdss_result_id`),
  KEY `cdss_result_study_id_fkey` (`study_id`),
  KEY `cdss_result_reviewed_by_fkey` (`reviewed_by`),
  CONSTRAINT `cdss_result_reviewed_by_fkey` FOREIGN KEY (`reviewed_by`) REFERENCES `staff` (`staff_id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `cdss_result_study_id_fkey` FOREIGN KEY (`study_id`) REFERENCES `imaging_study` (`study_id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `cdss_result`
--

LOCK TABLES `cdss_result` WRITE;
/*!40000 ALTER TABLE `cdss_result` DISABLE KEYS */;
INSERT INTO `cdss_result` VALUES (1,1,'demo-stub/txrv-densenet121','No finding',0.5466,NULL,'{\"stub\": true, \"scores\": {\"Pneumonia\": 0.1193, \"No finding\": 0.5466, \"Lung nodule\": 0.1998, \"Cardiomegaly\": 0.0221, \"Pleural effusion\": 0.1122}}',7,'ACCEPTED','2026-11-25 20:36:52.638');
/*!40000 ALTER TABLE `cdss_result` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `diagnosis`
--

DROP TABLE IF EXISTS `diagnosis`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `diagnosis` (
  `diagnosis_id` int NOT NULL AUTO_INCREMENT,
  `patient_id` int NOT NULL,
  `doctor_id` int NOT NULL,
  `order_id` int DEFAULT NULL,
  `icd10_code` varchar(10) COLLATE utf8mb4_unicode_ci NOT NULL,
  `description` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `diagnosed_at` date NOT NULL,
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`diagnosis_id`),
  KEY `diagnosis_patient_id_fkey` (`patient_id`),
  KEY `diagnosis_doctor_id_fkey` (`doctor_id`),
  KEY `diagnosis_order_id_fkey` (`order_id`),
  CONSTRAINT `diagnosis_doctor_id_fkey` FOREIGN KEY (`doctor_id`) REFERENCES `staff` (`staff_id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `diagnosis_order_id_fkey` FOREIGN KEY (`order_id`) REFERENCES `orders` (`order_id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `diagnosis_patient_id_fkey` FOREIGN KEY (`patient_id`) REFERENCES `patient` (`patient_id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `diagnosis`
--

LOCK TABLES `diagnosis` WRITE;
/*!40000 ALTER TABLE `diagnosis` DISABLE KEYS */;
INSERT INTO `diagnosis` VALUES (1,5,4,2,'I10','Hypertension','2026-11-25','2026-11-25 20:36:56.926');
/*!40000 ALTER TABLE `diagnosis` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `hl7_message`
--

DROP TABLE IF EXISTS `hl7_message`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `hl7_message` (
  `message_id` int NOT NULL AUTO_INCREMENT,
  `order_id` int DEFAULT NULL,
  `patient_id` int DEFAULT NULL,
  `message_type` varchar(20) COLLATE utf8mb4_unicode_ci NOT NULL,
  `direction` enum('OUTBOUND','INBOUND') COLLATE utf8mb4_unicode_ci NOT NULL,
  `status` enum('QUEUED','SENT','ACKED','FAILED') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'QUEUED',
  `control_id` varchar(50) COLLATE utf8mb4_unicode_ci NOT NULL,
  `raw_message` text COLLATE utf8mb4_unicode_ci NOT NULL,
  `ack_code` enum('AA','AE','AR') COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `error` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `sent_at` datetime(3) DEFAULT NULL,
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`message_id`),
  UNIQUE KEY `hl7_message_control_id_key` (`control_id`),
  KEY `hl7_message_order_id_fkey` (`order_id`),
  KEY `hl7_message_patient_id_fkey` (`patient_id`),
  CONSTRAINT `hl7_message_order_id_fkey` FOREIGN KEY (`order_id`) REFERENCES `orders` (`order_id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `hl7_message_patient_id_fkey` FOREIGN KEY (`patient_id`) REFERENCES `patient` (`patient_id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=21 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `hl7_message`
--

LOCK TABLES `hl7_message` WRITE;
/*!40000 ALTER TABLE `hl7_message` DISABLE KEYS */;
INSERT INTO `hl7_message` VALUES (1,1,1,'ORM^O01','OUTBOUND','ACKED','MLMWWL3SD7JLY1','MSH|^~\\&|MEDILINK|LAB_IMAGING|EMR_SIM|HOSPITAL|20261125223651||ORM^O01^ORM_O01|MLMWWL3SD7JLY1|P|2.5.1\rPID|1||1^^^MEDILINK^MR~SYNTHETIC-001^^^EG^NI||Mahmoud^Aya||20020514|F|||||\rPV1|1|O\rORC|NW|1-1|||||^^^^^R||20261125223651|||5^Nour Khaled\rOBR|1|1-1||RAD002^Chest X-Ray^MEDILINK|||20261125223651','AA',NULL,'2026-11-25 20:36:51.405','2026-11-25 20:36:51.181'),(2,1,1,'ACK','INBOUND','ACKED','MLMWWL3SJXOMAX','MSH|^~\\&|MEDILINK|LAB_IMAGING|EMR_SIM|HOSPITAL|20261125223651||ACK|MLMWWL3SJXOMAX|P|2.5.1\rMSA|AA|MLMWWL3SD7JLY1|','AA',NULL,'2026-11-25 20:36:51.405','2026-11-25 20:36:51.546'),(3,1,1,'ORU^R01','OUTBOUND','ACKED','MLMWWL3UKFU9BL','MSH|^~\\&|MEDILINK|LAB_IMAGING|EMR_SIM|HOSPITAL|20261125223654||ORU^R01^ORU_R01|MLMWWL3UKFU9BL|P|2.5.1\rPID|1||1^^^MEDILINK^MR~SYNTHETIC-001^^^EG^NI||Mahmoud^Aya||20020514|F|||||\rOBR|1|1-1||RAD002^Chest X-Ray^MEDILINK|||20261125223654||||||||||||||||F\rOBX|1|TX|FINDINGS||Lungs are clear.||||||F\rOBX|2|TX|IMPRESSION||Normal chest.||||||F','AA',NULL,'2026-11-25 20:36:54.121','2026-11-25 20:36:54.017'),(4,1,1,'ACK','INBOUND','ACKED','MLMWWL3UNDZAPD','MSH|^~\\&|MEDILINK|LAB_IMAGING|EMR_SIM|HOSPITAL|20261125223654||ACK|MLMWWL3UNDZAPD|P|2.5.1\rMSA|AA|MLMWWL3UKFU9BL|','AA',NULL,'2026-11-25 20:36:54.121','2026-11-25 20:36:54.282'),(5,2,5,'ORM^O01','OUTBOUND','ACKED','MLMWWL3X2N1535','MSH|^~\\&|MEDILINK|LAB_IMAGING|EMR_SIM|HOSPITAL|20261125223657||ORM^O01^ORM_O01|MLMWWL3X2N1535|P|2.5.1\rPID|1||5^^^MEDILINK^MR~SYNTHETIC-005^^^EG^NI||Ibrahim^Laila||19920117|F|||||\rPV1|1|O\rORC|NW|2-2|||||^^^^^S||20261125223657|||4^Omar Nabil\rOBR|1|2-2||LAB001^Basic Metabolic Panel^MEDILINK|||20261125223657','AA',NULL,'2026-11-25 20:36:57.434','2026-11-25 20:36:57.266'),(6,2,5,'ACK','INBOUND','ACKED','MLMWWL3X7EEX78','MSH|^~\\&|MEDILINK|LAB_IMAGING|EMR_SIM|HOSPITAL|20261125223657||ACK|MLMWWL3X7EEX78|P|2.5.1\rMSA|AA|MLMWWL3X2N1535|','AA',NULL,'2026-11-25 20:36:57.434','2026-11-25 20:36:57.612'),(7,2,5,'ORU^R01','OUTBOUND','ACKED','MLMWWL3YAMBQ5O','MSH|^~\\&|MEDILINK|LAB_IMAGING|EMR_SIM|HOSPITAL|20261125223658||ORU^R01^ORU_R01|MLMWWL3YAMBQ5O|P|2.5.1\rPID|1||5^^^MEDILINK^MR~SYNTHETIC-005^^^EG^NI||Ibrahim^Laila||19920117|F|||||\rOBR|1|2-2||LAB001^Basic Metabolic Panel^MEDILINK|||20261125223658||||||||||||||||F\rOBX|1|NM|Sodium||140|mmol/L|135-145|N|||F\rOBX|2|NM|Potassium||6.9|mmol/L|3.5-5.1|AA|||F\rOBX|3|NM|Glucose||90|mg/dL|70-99|N|||F\rOBX|4|NM|Creatinine||1|mg/dL|0.6-1.3|N|||F','AA',NULL,'2026-11-25 20:36:59.069','2026-11-25 20:36:58.850'),(8,2,5,'ACK','INBOUND','ACKED','MLMWWL3YGSE686','MSH|^~\\&|MEDILINK|LAB_IMAGING|EMR_SIM|HOSPITAL|20261125223659||ACK|MLMWWL3YGSE686|P|2.5.1\rMSA|AA|MLMWWL3YAMBQ5O|','AA',NULL,'2026-11-25 20:36:59.069','2026-11-25 20:36:59.265'),(9,NULL,6,'ADT^A04','OUTBOUND','ACKED','MLMWWPKSDW1FPI','MSH|^~\\&|MEDILINK|LAB_IMAGING|EMR_SIM|HOSPITAL|20261126004202||ADT^A04^ADT_A01|MLMWWPKSDW1FPI|P|2.5.1\rEVN|A04|20261126004202\rPID|1||6^^^MEDILINK^MR~12345678911111^^^EG^NI||Basant^Basant||20100321|F|||||\rPV1|1|O','AA',NULL,'2026-11-25 22:42:04.213','2026-11-25 22:42:02.853'),(10,NULL,6,'ACK','INBOUND','ACKED','MLMWWPKTH0ETPP','MSH|^~\\&|MEDILINK|LAB_IMAGING|EMR_SIM|HOSPITAL|20261126004204||ACK|MLMWWPKTH0ETPP|P|2.5.1\rMSA|AA|MLMWWPKSDW1FPI|','AA',NULL,'2026-11-25 22:42:04.213','2026-11-25 22:42:04.968'),(11,NULL,6,'SIU^S12','OUTBOUND','ACKED','MLMWWRDMVNR6IL','MSH|^~\\&|MEDILINK|LAB_IMAGING|EMR_SIM|HOSPITAL|20261126013228||SIU^S12^SIU_S12|MLMWWRDMVNR6IL|P|2.5.1\rSCH|1|||||||||||^^^20261127163500\rPID|1||6^^^MEDILINK^MR~12345678911111^^^EG^NI||Basant^Basant||20100321|F|||||\rAIS|1||RAD002^Chest X-Ray^MEDILINK|20261127163500','AA',NULL,'2026-11-25 23:32:28.818','2026-11-25 23:32:28.376'),(12,NULL,6,'ACK','INBOUND','ACKED','MLMWWRDN9UC7D5','MSH|^~\\&|MEDILINK|LAB_IMAGING|EMR_SIM|HOSPITAL|20261126013228||ACK|MLMWWRDN9UC7D5|P|2.5.1\rMSA|AA|MLMWWRDMVNR6IL|','AA',NULL,'2026-11-25 23:32:28.818','2026-11-25 23:32:29.256'),(13,NULL,8,'ADT^A04','OUTBOUND','ACKED','MLMWWT446NR27X','MSH|^~\\&|MEDILINK|LAB_IMAGING|EMR_SIM|HOSPITAL|20261126022103||ADT^A04^ADT_A01|MLMWWT446NR27X|P|2.5.1\rEVN|A04|20261126022103\rPID|1||8^^^MEDILINK^MR~12345678911115^^^EG^NI||Hend^Hend||19780407|F|||||\rPV1|1|O','AA',NULL,'2026-11-26 00:21:03.842','2026-11-26 00:21:03.410'),(14,NULL,8,'ACK','INBOUND','ACKED','MLMWWT44IP0QLP','MSH|^~\\&|MEDILINK|LAB_IMAGING|EMR_SIM|HOSPITAL|20261126022103||ACK|MLMWWT44IP0QLP|P|2.5.1\rMSA|AA|MLMWWT446NR27X|','AA',NULL,'2026-11-26 00:21:03.842','2026-11-26 00:21:04.021'),(15,NULL,8,'SIU^S12','OUTBOUND','ACKED','MLMWWT607IZTMY','MSH|^~\\&|MEDILINK|LAB_IMAGING|EMR_SIM|HOSPITAL|20261126022231||SIU^S12^SIU_S12|MLMWWT607IZTMY|P|2.5.1\rSCH|2|||||||||||^^^20261201192400\rPID|1||8^^^MEDILINK^MR~12345678911115^^^EG^NI||Hend^Hend||19780407|F|||||\rAIS|1||RAD002^Chest X-Ray^MEDILINK|20261201192400','AA',NULL,'2026-11-26 00:22:31.857','2026-11-26 00:22:31.572'),(16,NULL,8,'ACK','INBOUND','ACKED','MLMWWT60FL1IVG','MSH|^~\\&|MEDILINK|LAB_IMAGING|EMR_SIM|HOSPITAL|20261126022231||ACK|MLMWWT60FL1IVG|P|2.5.1\rMSA|AA|MLMWWT607IZTMY|','AA',NULL,'2026-11-26 00:22:31.857','2026-11-26 00:22:32.148'),(17,3,6,'ORM^O01','OUTBOUND','ACKED','MLMWXCJKFGS4S4','MSH|^~\\&|MEDILINK|LAB_IMAGING|EMR_SIM|HOSPITAL|20261126112457||ORM^O01^ORM_O01|MLMWXCJKFGS4S4|P|2.5.1\rPID|1||6^^^MEDILINK^MR~12345678911111^^^EG^NI||Basant^Basant||20100321|F|||||\rPV1|1|O\rORC|NW|3-3|||||^^^^^R||20261126112457|||5^Nour Khaled\rOBR|1|3-3||RAD002^Chest X-Ray^MEDILINK|||20261126112457','AA',NULL,'2026-11-26 09:24:57.151','2026-11-26 09:24:57.007'),(18,3,6,'ACK','INBOUND','ACKED','MLMWXCJKJIWRRV','MSH|^~\\&|MEDILINK|LAB_IMAGING|EMR_SIM|HOSPITAL|20261126112457||ACK|MLMWXCJKJIWRRV|P|2.5.1\rMSA|AA|MLMWXCJKFGS4S4|','AA',NULL,'2026-11-26 09:24:57.151','2026-11-26 09:24:57.406'),(19,4,5,'ORM^O01','OUTBOUND','ACKED','MLMWXCPNK32IVF','MSH|^~\\&|MEDILINK|LAB_IMAGING|EMR_SIM|HOSPITAL|20261126112940||ORM^O01^ORM_O01|MLMWXCPNK32IVF|P|2.5.1\rPID|1||5^^^MEDILINK^MR~SYNTHETIC-005^^^EG^NI||Ibrahim^Laila||19920117|F|||||\rPV1|1|O\rORC|NW|4-4|||||^^^^^R||20261126112940|||5^Nour Khaled\rOBR|1|4-4||LAB001^Basic Metabolic Panel^MEDILINK|||20261126112940','AA',NULL,'2026-11-26 09:29:41.520','2026-11-26 09:29:40.997'),(20,4,5,'ACK','INBOUND','ACKED','MLMWXCPNYOX0R4','MSH|^~\\&|MEDILINK|LAB_IMAGING|EMR_SIM|HOSPITAL|20261126112941||ACK|MLMWXCPNYOX0R4|P|2.5.1\rMSA|AA|MLMWXCPNK32IVF|','AA',NULL,'2026-11-26 09:29:41.520','2026-11-26 09:29:42.082');
/*!40000 ALTER TABLE `hl7_message` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `imaging_series`
--

DROP TABLE IF EXISTS `imaging_series`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `imaging_series` (
  `series_id` int NOT NULL AUTO_INCREMENT,
  `study_id` int NOT NULL,
  `series_uid` varchar(128) COLLATE utf8mb4_unicode_ci NOT NULL,
  `modality` varchar(10) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `body_part` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `description` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `num_instances` int DEFAULT NULL,
  `storage_path` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`series_id`),
  UNIQUE KEY `imaging_series_series_uid_key` (`series_uid`),
  KEY `imaging_series_study_id_fkey` (`study_id`),
  CONSTRAINT `imaging_series_study_id_fkey` FOREIGN KEY (`study_id`) REFERENCES `imaging_study` (`study_id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `imaging_series`
--

LOCK TABLES `imaging_series` WRITE;
/*!40000 ALTER TABLE `imaging_series` DISABLE KEYS */;
INSERT INTO `imaging_series` VALUES (1,1,'2.25.339357827357870936857573760936113979022','CR','CHEST','PA view',1,'orthanc://series/2.25.339357827357870936857573760936113979022');
/*!40000 ALTER TABLE `imaging_series` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `imaging_study`
--

DROP TABLE IF EXISTS `imaging_study`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `imaging_study` (
  `study_id` int NOT NULL AUTO_INCREMENT,
  `item_id` int NOT NULL,
  `dicom_study_uid` varchar(128) COLLATE utf8mb4_unicode_ci NOT NULL,
  `image_path` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `performed_at` datetime(3) DEFAULT NULL,
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` datetime(3) NOT NULL,
  PRIMARY KEY (`study_id`),
  UNIQUE KEY `imaging_study_item_id_key` (`item_id`),
  UNIQUE KEY `imaging_study_dicom_study_uid_key` (`dicom_study_uid`),
  CONSTRAINT `imaging_study_item_id_fkey` FOREIGN KEY (`item_id`) REFERENCES `order_item` (`item_id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `imaging_study`
--

LOCK TABLES `imaging_study` WRITE;
/*!40000 ALTER TABLE `imaging_study` DISABLE KEYS */;
INSERT INTO `imaging_study` VALUES (1,1,'2.25.237231439662121475320620746155860588822','orthanc://studies/2.25.237231439662121475320620746155860588822','2026-11-25 20:36:52.064','2026-11-25 20:36:52.068','2026-11-25 20:36:52.068');
/*!40000 ALTER TABLE `imaging_study` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `invoice`
--

DROP TABLE IF EXISTS `invoice`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `invoice` (
  `invoice_id` int NOT NULL AUTO_INCREMENT,
  `patient_id` int NOT NULL,
  `order_id` int NOT NULL,
  `total` decimal(10,2) NOT NULL,
  `payment_status` enum('UNPAID','PARTIAL','PAID') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'UNPAID',
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` datetime(3) NOT NULL,
  PRIMARY KEY (`invoice_id`),
  UNIQUE KEY `invoice_order_id_key` (`order_id`),
  KEY `invoice_patient_id_fkey` (`patient_id`),
  CONSTRAINT `invoice_order_id_fkey` FOREIGN KEY (`order_id`) REFERENCES `orders` (`order_id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `invoice_patient_id_fkey` FOREIGN KEY (`patient_id`) REFERENCES `patient` (`patient_id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=3 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `invoice`
--

LOCK TABLES `invoice` WRITE;
/*!40000 ALTER TABLE `invoice` DISABLE KEYS */;
INSERT INTO `invoice` VALUES (1,1,1,250.00,'UNPAID','2026-11-25 20:36:54.583','2026-11-25 20:36:54.583'),(2,5,2,150.00,'UNPAID','2026-11-25 20:36:59.705','2026-11-25 20:36:59.705');
/*!40000 ALTER TABLE `invoice` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `invoice_item`
--

DROP TABLE IF EXISTS `invoice_item`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `invoice_item` (
  `invoice_item_id` int NOT NULL AUTO_INCREMENT,
  `invoice_id` int NOT NULL,
  `order_item_id` int NOT NULL,
  `price` decimal(10,2) NOT NULL,
  `icd10_code` varchar(10) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`invoice_item_id`),
  UNIQUE KEY `invoice_item_order_item_id_key` (`order_item_id`),
  KEY `invoice_item_invoice_id_fkey` (`invoice_id`),
  CONSTRAINT `invoice_item_invoice_id_fkey` FOREIGN KEY (`invoice_id`) REFERENCES `invoice` (`invoice_id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `invoice_item_order_item_id_fkey` FOREIGN KEY (`order_item_id`) REFERENCES `order_item` (`item_id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=3 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `invoice_item`
--

LOCK TABLES `invoice_item` WRITE;
/*!40000 ALTER TABLE `invoice_item` DISABLE KEYS */;
INSERT INTO `invoice_item` VALUES (1,1,1,250.00,NULL),(2,2,2,150.00,'I10');
/*!40000 ALTER TABLE `invoice_item` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `lab_result`
--

DROP TABLE IF EXISTS `lab_result`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `lab_result` (
  `result_id` int NOT NULL AUTO_INCREMENT,
  `item_id` int NOT NULL,
  `test_name` varchar(80) COLLATE utf8mb4_unicode_ci NOT NULL,
  `value` varchar(40) COLLATE utf8mb4_unicode_ci NOT NULL,
  `unit` varchar(20) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `normal_range` varchar(40) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `flag` enum('NORMAL','HIGH','LOW','CRITICAL') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'NORMAL',
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`result_id`),
  KEY `lab_result_item_id_fkey` (`item_id`),
  CONSTRAINT `lab_result_item_id_fkey` FOREIGN KEY (`item_id`) REFERENCES `order_item` (`item_id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=5 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `lab_result`
--

LOCK TABLES `lab_result` WRITE;
/*!40000 ALTER TABLE `lab_result` DISABLE KEYS */;
INSERT INTO `lab_result` VALUES (1,2,'Sodium','140','mmol/L','135-145','NORMAL','2026-11-25 20:36:58.349'),(2,2,'Potassium','6.9','mmol/L','3.5-5.1','CRITICAL','2026-11-25 20:36:58.349'),(3,2,'Glucose','90','mg/dL','70-99','NORMAL','2026-11-25 20:36:58.349'),(4,2,'Creatinine','1','mg/dL','0.6-1.3','NORMAL','2026-11-25 20:36:58.349');
/*!40000 ALTER TABLE `lab_result` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `order_item`
--

DROP TABLE IF EXISTS `order_item`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `order_item` (
  `item_id` int NOT NULL AUTO_INCREMENT,
  `order_id` int NOT NULL,
  `service_id` int NOT NULL,
  `performed_by` int DEFAULT NULL,
  `status` enum('ORDERED','IN_PROGRESS','COMPLETED','CANCELLED') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'ORDERED',
  `completed_at` datetime(3) DEFAULT NULL,
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` datetime(3) NOT NULL,
  PRIMARY KEY (`item_id`),
  KEY `order_item_order_id_fkey` (`order_id`),
  KEY `order_item_service_id_fkey` (`service_id`),
  KEY `order_item_performed_by_fkey` (`performed_by`),
  CONSTRAINT `order_item_order_id_fkey` FOREIGN KEY (`order_id`) REFERENCES `orders` (`order_id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `order_item_performed_by_fkey` FOREIGN KEY (`performed_by`) REFERENCES `staff` (`staff_id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `order_item_service_id_fkey` FOREIGN KEY (`service_id`) REFERENCES `service` (`service_id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=5 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `order_item`
--

LOCK TABLES `order_item` WRITE;
/*!40000 ALTER TABLE `order_item` DISABLE KEYS */;
INSERT INTO `order_item` VALUES (1,1,2,7,'COMPLETED','2026-11-25 20:36:53.837','2026-11-25 20:36:50.521','2026-11-25 20:36:53.839'),(2,2,1,6,'COMPLETED','2026-11-25 20:36:58.353','2026-11-25 20:36:56.905','2026-11-25 20:36:58.355'),(3,3,2,NULL,'ORDERED',NULL,'2026-11-26 09:24:56.506','2026-11-26 09:24:56.506'),(4,4,1,6,'IN_PROGRESS',NULL,'2026-11-26 09:29:39.679','2026-11-26 09:30:38.700');
/*!40000 ALTER TABLE `order_item` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `orders`
--

DROP TABLE IF EXISTS `orders`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `orders` (
  `order_id` int NOT NULL AUTO_INCREMENT,
  `patient_id` int NOT NULL,
  `doctor_id` int NOT NULL,
  `appointment_id` int DEFAULT NULL,
  `order_date` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `priority` enum('ROUTINE','URGENT','STAT') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'ROUTINE',
  `status` enum('ORDERED','IN_PROGRESS','COMPLETED','CANCELLED') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'ORDERED',
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` datetime(3) NOT NULL,
  PRIMARY KEY (`order_id`),
  UNIQUE KEY `orders_appointment_id_key` (`appointment_id`),
  KEY `orders_patient_id_fkey` (`patient_id`),
  KEY `orders_doctor_id_fkey` (`doctor_id`),
  CONSTRAINT `orders_appointment_id_fkey` FOREIGN KEY (`appointment_id`) REFERENCES `appointment` (`appointment_id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `orders_doctor_id_fkey` FOREIGN KEY (`doctor_id`) REFERENCES `staff` (`staff_id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `orders_patient_id_fkey` FOREIGN KEY (`patient_id`) REFERENCES `patient` (`patient_id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=5 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `orders`
--

LOCK TABLES `orders` WRITE;
/*!40000 ALTER TABLE `orders` DISABLE KEYS */;
INSERT INTO `orders` VALUES (1,1,5,NULL,'2026-11-25 20:36:50.521','URGENT','COMPLETED','2026-11-25 20:36:50.521','2026-11-25 20:36:54.423'),(2,5,4,NULL,'2026-11-25 20:36:56.905','STAT','COMPLETED','2026-11-25 20:36:56.905','2026-11-25 20:36:59.437'),(3,6,5,NULL,'2026-11-26 09:24:56.506','URGENT','ORDERED','2026-11-26 09:24:56.506','2026-11-26 09:24:56.506'),(4,5,5,NULL,'2026-11-26 09:29:39.679','URGENT','IN_PROGRESS','2026-11-26 09:29:39.679','2026-11-26 09:30:39.084');
/*!40000 ALTER TABLE `orders` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `patient`
--

DROP TABLE IF EXISTS `patient`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `patient` (
  `patient_id` int NOT NULL AUTO_INCREMENT,
  `full_name` varchar(120) COLLATE utf8mb4_unicode_ci NOT NULL,
  `national_id` varchar(20) COLLATE utf8mb4_unicode_ci NOT NULL,
  `birth_date` date NOT NULL,
  `gender` enum('MALE','FEMALE') COLLATE utf8mb4_unicode_ci NOT NULL,
  `phone` varchar(20) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `email` varchar(120) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `address` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` datetime(3) NOT NULL,
  PRIMARY KEY (`patient_id`),
  UNIQUE KEY `patient_national_id_key` (`national_id`)
) ENGINE=InnoDB AUTO_INCREMENT=9 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `patient`
--

LOCK TABLES `patient` WRITE;
/*!40000 ALTER TABLE `patient` DISABLE KEYS */;
INSERT INTO `patient` VALUES (1,'Aya Mahmoud','SYNTHETIC-001','2002-05-14','FEMALE',NULL,NULL,NULL,'2026-11-25 20:35:20.547','2026-11-25 20:35:20.547'),(2,'Omar Adel','SYNTHETIC-002','1997-09-20','MALE',NULL,NULL,NULL,'2026-11-25 20:35:21.065','2026-11-25 20:35:21.065'),(3,'Mona Salah','SYNTHETIC-003','1985-02-06','FEMALE',NULL,NULL,NULL,'2026-11-25 20:35:21.083','2026-11-25 20:35:21.083'),(4,'Hassan Ali','SYNTHETIC-004','1974-11-03','MALE',NULL,NULL,NULL,'2026-11-25 20:35:21.087','2026-11-25 20:35:21.087'),(5,'Laila Ibrahim','SYNTHETIC-005','1992-01-17','FEMALE',NULL,NULL,NULL,'2026-11-25 20:35:21.092','2026-11-25 20:35:21.092'),(6,'Basant','12345678911111','2010-03-21','FEMALE',NULL,NULL,NULL,'2026-11-25 22:42:01.702','2026-11-25 22:42:01.702'),(8,'Hend','12345678911115','1978-04-07','FEMALE',NULL,NULL,NULL,'2026-11-26 00:21:03.240','2026-11-26 00:21:03.240');
/*!40000 ALTER TABLE `patient` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `payment`
--

DROP TABLE IF EXISTS `payment`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `payment` (
  `payment_id` int NOT NULL AUTO_INCREMENT,
  `invoice_id` int NOT NULL,
  `amount` decimal(10,2) NOT NULL,
  `method` enum('CASH','CARD','INSURANCE') COLLATE utf8mb4_unicode_ci NOT NULL,
  `paid_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`payment_id`),
  KEY `payment_invoice_id_fkey` (`invoice_id`),
  CONSTRAINT `payment_invoice_id_fkey` FOREIGN KEY (`invoice_id`) REFERENCES `invoice` (`invoice_id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `payment`
--

LOCK TABLES `payment` WRITE;
/*!40000 ALTER TABLE `payment` DISABLE KEYS */;
/*!40000 ALTER TABLE `payment` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `prescription`
--

DROP TABLE IF EXISTS `prescription`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `prescription` (
  `prescription_id` int NOT NULL AUTO_INCREMENT,
  `patient_id` int NOT NULL,
  `doctor_id` int NOT NULL,
  `issue_date` date NOT NULL,
  `notes` text COLLATE utf8mb4_unicode_ci,
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` datetime(3) NOT NULL,
  PRIMARY KEY (`prescription_id`),
  KEY `prescription_patient_id_fkey` (`patient_id`),
  KEY `prescription_doctor_id_fkey` (`doctor_id`),
  CONSTRAINT `prescription_doctor_id_fkey` FOREIGN KEY (`doctor_id`) REFERENCES `staff` (`staff_id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `prescription_patient_id_fkey` FOREIGN KEY (`patient_id`) REFERENCES `patient` (`patient_id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `prescription`
--

LOCK TABLES `prescription` WRITE;
/*!40000 ALTER TABLE `prescription` DISABLE KEYS */;
/*!40000 ALTER TABLE `prescription` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `prescription_item`
--

DROP TABLE IF EXISTS `prescription_item`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `prescription_item` (
  `prescription_item_id` int NOT NULL AUTO_INCREMENT,
  `prescription_id` int NOT NULL,
  `drug_name` varchar(100) COLLATE utf8mb4_unicode_ci NOT NULL,
  `dose` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `frequency` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `duration_days` int DEFAULT NULL,
  PRIMARY KEY (`prescription_item_id`),
  KEY `prescription_item_prescription_id_fkey` (`prescription_id`),
  CONSTRAINT `prescription_item_prescription_id_fkey` FOREIGN KEY (`prescription_id`) REFERENCES `prescription` (`prescription_id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `prescription_item`
--

LOCK TABLES `prescription_item` WRITE;
/*!40000 ALTER TABLE `prescription_item` DISABLE KEYS */;
/*!40000 ALTER TABLE `prescription_item` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `radiology_report`
--

DROP TABLE IF EXISTS `radiology_report`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `radiology_report` (
  `report_id` int NOT NULL AUTO_INCREMENT,
  `study_id` int NOT NULL,
  `radiologist_id` int NOT NULL,
  `findings` text COLLATE utf8mb4_unicode_ci,
  `impression` text COLLATE utf8mb4_unicode_ci,
  `status` enum('DRAFT','FINAL') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'DRAFT',
  `signed_at` datetime(3) DEFAULT NULL,
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` datetime(3) NOT NULL,
  PRIMARY KEY (`report_id`),
  UNIQUE KEY `radiology_report_study_id_key` (`study_id`),
  KEY `radiology_report_radiologist_id_fkey` (`radiologist_id`),
  CONSTRAINT `radiology_report_radiologist_id_fkey` FOREIGN KEY (`radiologist_id`) REFERENCES `staff` (`staff_id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `radiology_report_study_id_fkey` FOREIGN KEY (`study_id`) REFERENCES `imaging_study` (`study_id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `radiology_report`
--

LOCK TABLES `radiology_report` WRITE;
/*!40000 ALTER TABLE `radiology_report` DISABLE KEYS */;
INSERT INTO `radiology_report` VALUES (1,1,7,'Lungs are clear.','Normal chest.','FINAL','2026-11-25 20:36:53.795','2026-11-25 20:36:53.427','2026-11-25 20:36:53.799');
/*!40000 ALTER TABLE `radiology_report` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `service`
--

DROP TABLE IF EXISTS `service`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `service` (
  `service_id` int NOT NULL AUTO_INCREMENT,
  `name` varchar(100) COLLATE utf8mb4_unicode_ci NOT NULL,
  `type` enum('LAB','RADIOLOGY') COLLATE utf8mb4_unicode_ci NOT NULL,
  `modality` varchar(10) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `price` decimal(10,2) NOT NULL,
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` datetime(3) NOT NULL,
  PRIMARY KEY (`service_id`),
  UNIQUE KEY `service_name_key` (`name`)
) ENGINE=InnoDB AUTO_INCREMENT=3 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `service`
--

LOCK TABLES `service` WRITE;
/*!40000 ALTER TABLE `service` DISABLE KEYS */;
INSERT INTO `service` VALUES (1,'Basic Metabolic Panel','LAB',NULL,150.00,'2026-11-25 20:35:21.386','2026-11-25 20:35:21.386'),(2,'Chest X-Ray','RADIOLOGY','CR',250.00,'2026-11-25 20:35:21.386','2026-11-25 20:35:21.386');
/*!40000 ALTER TABLE `service` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `staff`
--

DROP TABLE IF EXISTS `staff`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `staff` (
  `staff_id` int NOT NULL AUTO_INCREMENT,
  `full_name` varchar(120) COLLATE utf8mb4_unicode_ci NOT NULL,
  `role` enum('DOCTOR','LAB_TECH','RADIOLOGIST','RECEPTIONIST','ADMIN') COLLATE utf8mb4_unicode_ci NOT NULL,
  `specialty` varchar(80) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `phone` varchar(20) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` datetime(3) NOT NULL,
  PRIMARY KEY (`staff_id`)
) ENGINE=InnoDB AUTO_INCREMENT=8 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `staff`
--

LOCK TABLES `staff` WRITE;
/*!40000 ALTER TABLE `staff` DISABLE KEYS */;
INSERT INTO `staff` VALUES (1,'System Administrator','ADMIN',NULL,NULL,'2026-11-25 20:35:21.133','2026-11-25 20:35:21.133'),(2,'Rania Hassan','RECEPTIONIST',NULL,NULL,'2026-11-25 20:35:21.227','2026-11-25 20:35:21.227'),(3,'Salma Ahmed','DOCTOR',NULL,NULL,'2026-11-25 20:35:21.236','2026-11-25 20:35:21.236'),(4,'Omar Nabil','DOCTOR',NULL,NULL,'2026-11-25 20:35:21.244','2026-11-25 20:35:21.244'),(5,'Nour Khaled','DOCTOR',NULL,NULL,'2026-11-25 20:35:21.253','2026-11-25 20:35:21.253'),(6,'Karim Mostafa','LAB_TECH',NULL,NULL,'2026-11-25 20:35:21.261','2026-11-25 20:35:21.261'),(7,'Youssef Adel','RADIOLOGIST',NULL,NULL,'2026-11-25 20:35:21.269','2026-11-25 20:35:21.269');
/*!40000 ALTER TABLE `staff` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `user_account`
--

DROP TABLE IF EXISTS `user_account`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `user_account` (
  `user_id` int NOT NULL AUTO_INCREMENT,
  `username` varchar(50) COLLATE utf8mb4_unicode_ci NOT NULL,
  `password_hash` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `role` enum('ADMIN','DOCTOR','LAB_TECH','RADIOLOGIST','RECEPTIONIST','PATIENT') COLLATE utf8mb4_unicode_ci NOT NULL,
  `staff_id` int DEFAULT NULL,
  `patient_id` int DEFAULT NULL,
  `is_active` tinyint(1) NOT NULL DEFAULT '1',
  `last_login` datetime(3) DEFAULT NULL,
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` datetime(3) NOT NULL,
  PRIMARY KEY (`user_id`),
  UNIQUE KEY `user_account_username_key` (`username`),
  UNIQUE KEY `user_account_staff_id_key` (`staff_id`),
  UNIQUE KEY `user_account_patient_id_key` (`patient_id`),
  CONSTRAINT `user_account_patient_id_fkey` FOREIGN KEY (`patient_id`) REFERENCES `patient` (`patient_id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `user_account_staff_id_fkey` FOREIGN KEY (`staff_id`) REFERENCES `staff` (`staff_id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=9 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `user_account`
--

LOCK TABLES `user_account` WRITE;
/*!40000 ALTER TABLE `user_account` DISABLE KEYS */;
INSERT INTO `user_account` VALUES (1,'admin','$2b$10$NFAduXvye73iw9ZW.xCQIu9VRunvOukytU7lXR4MysaPq9uQ7R1cS','ADMIN',1,NULL,1,'2026-11-26 00:17:55.572','2026-11-25 20:35:21.140','2026-11-26 00:17:55.584'),(2,'reception.rania','$2b$10$NFAduXvye73iw9ZW.xCQIu9VRunvOukytU7lXR4MysaPq9uQ7R1cS','RECEPTIONIST',2,NULL,1,'2026-11-26 09:20:19.237','2026-11-25 20:35:21.231','2026-11-26 09:20:19.239'),(3,'dr.salma','$2b$10$NFAduXvye73iw9ZW.xCQIu9VRunvOukytU7lXR4MysaPq9uQ7R1cS','DOCTOR',3,NULL,1,'2026-11-26 00:57:14.985','2026-11-25 20:35:21.240','2026-11-26 00:57:14.987'),(4,'dr.omar','$2b$10$NFAduXvye73iw9ZW.xCQIu9VRunvOukytU7lXR4MysaPq9uQ7R1cS','DOCTOR',4,NULL,1,'2026-11-25 20:36:56.133','2026-11-25 20:35:21.248','2026-11-25 20:36:56.136'),(5,'dr.nour','$2b$10$NFAduXvye73iw9ZW.xCQIu9VRunvOukytU7lXR4MysaPq9uQ7R1cS','DOCTOR',5,NULL,1,'2026-11-26 09:29:15.598','2026-11-25 20:35:21.257','2026-11-26 09:29:15.599'),(6,'lab.karim','$2b$10$NFAduXvye73iw9ZW.xCQIu9VRunvOukytU7lXR4MysaPq9uQ7R1cS','LAB_TECH',6,NULL,1,'2026-11-26 09:48:26.489','2026-11-25 20:35:21.265','2026-11-26 09:48:26.490'),(7,'rad.youssef','$2b$10$NFAduXvye73iw9ZW.xCQIu9VRunvOukytU7lXR4MysaPq9uQ7R1cS','RADIOLOGIST',7,NULL,1,'2026-11-26 09:32:23.891','2026-11-25 20:35:21.273','2026-11-26 09:32:23.892'),(8,'aya.mahmoud','$2b$10$NFAduXvye73iw9ZW.xCQIu9VRunvOukytU7lXR4MysaPq9uQ7R1cS','PATIENT',NULL,1,1,'2026-11-26 09:35:20.261','2026-11-25 20:35:21.277','2026-11-26 09:35:20.265');
/*!40000 ALTER TABLE `user_account` ENABLE KEYS */;
UNLOCK TABLES;
/*!40103 SET TIME_ZONE=@OLD_TIME_ZONE */;

/*!40101 SET SQL_MODE=@OLD_SQL_MODE */;
/*!40014 SET FOREIGN_KEY_CHECKS=@OLD_FOREIGN_KEY_CHECKS */;
/*!40014 SET UNIQUE_CHECKS=@OLD_UNIQUE_CHECKS */;
/*!40101 SET CHARACTER_SET_CLIENT=@OLD_CHARACTER_SET_CLIENT */;
/*!40101 SET CHARACTER_SET_RESULTS=@OLD_CHARACTER_SET_RESULTS */;
/*!40101 SET COLLATION_CONNECTION=@OLD_COLLATION_CONNECTION */;
/*!40111 SET SQL_NOTES=@OLD_SQL_NOTES */;

-- Dump completed on 2026-12-10 15:57:36
