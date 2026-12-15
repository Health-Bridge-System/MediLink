# MediLink patient guide

MediLink is the online portal of the MediLink Diagnostic Center. With it you can book visits, see your
results, scans and prescriptions, and pay your bills.

Open **http://localhost:5173** in Chrome, Edge or Firefox.

## 1. Create your account

1. On the sign-in page, under *New patient?*, choose **Create a portal account**.
2. Enter your full name, your 14-digit national ID, birth date, sex, and optionally phone, email and address.
3. Choose a username and a password (at least 8 characters, with a letter and a number).
4. Click **Create account**. You are signed in straight away.

Already registered at the front desk? Ask reception for your account, or sign in with the username they gave you.

## 2. Your home page (My health)

After signing in you see:

- Your next appointments, with date, time and service.
- **Recent results**: values outside the normal range are marked high, low or critical.
- **Prescriptions** from your doctors.

## 3. Book an appointment

1. Open **Appointments** in the menu and click **Book appointment**.
2. Choose the service (a lab test or a scan), the date and time, and add a note if you wish.
3. Click **Book**. The appointment appears in your list as *Scheduled*.

To cancel a scheduled appointment, click **Cancel** next to it.

## 4. Your medical record (My records)

**My records** shows everything MediLink holds about you, in tabs:

| Tab | What you see |
|---|---|
| Orders & results | Every test or scan ordered for you, its status and results. Lab values show the normal range; radiology shows the signed report. Click **Open viewer** on a scan to look at the images. |
| Diagnoses | Your diagnoses with their ICD-10 codes |
| Prescriptions | Each prescription: medicines, dose, how often, for how many days, and your doctor's **treatment plan** |
| Appointments | Past and upcoming visits |
| Invoices | Your bills, what is paid and what you still owe |

Results appear only after they are final: a lab technician has entered them, or a radiologist has signed the report.

### Looking at your scans

In the image viewer, scroll to move through the slices, and use **Ctrl + scroll** to zoom. The tool menu has
contrast, zoom and pan. Your doctor's notes and measurements are shown on the images.
The automatic analysis (CDSS) is for your doctors and is not shown to patients.

## 5. Pay a bill

1. Open **My records → Invoices**.
2. Click **Pay online** next to an unpaid invoice.
3. Check the amount (you can pay part of it) and click **Pay**.

The invoice changes to *Paid* or *Partially paid*. Cash and insurance payments are made at the front desk.
In this project the card payment is simulated, so no card details are requested.

## 6. Update your contact details

Click **My details** at the top of **My records** to change your phone, email or address.
To correct your name, birth date or national ID, ask the front desk.

## 7. Privacy

- You can see only your own record.
- Every time staff open or change your record it is written to an audit log.
- Sign out with the button at the top right when you use a shared computer.
