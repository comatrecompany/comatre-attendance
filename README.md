# كوماتري — نظام الحضور والانصراف

تطبيق ويب (HTML/CSS/JS) على Firebase Firestore + Auth، مستضاف على GitHub Pages.

- شاشة الموظف: كود → حضور/انصراف مع الموقع ونطاق الفرع وشبكة الشركة، وطلبات إذن/إجازة/بدل شيفت.
- لوحة المدير: دخول Firebase Auth (حساب إداري)، فروع وشيفتات وموظفين واستيراد Excel، سجل اليوم، الطلبات، تقرير فترة، تقفيل الشهر، تصدير Excel.
- مجموعات Firestore: att_employees, att_branches, att_shifts, att_punches, att_requests, att_days, att_settings (مشروع comatre-academy).
