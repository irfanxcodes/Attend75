const CMR_LOGIN_ENABLED = ['1', 'true', 'yes', 'on'].includes(
  String(import.meta.env.VITE_CMR_ENABLED ?? 'true').trim().toLowerCase(),
)

export const CMR_COLLEGE = Object.freeze({
  id: 'cmr',
  displayName: 'CMR Engineering College',
  brandLabel: 'A75 XCMR',
  partnerLabel: 'CMR',
  loginLabel: 'Registered mobile number',
  // Released by default; set VITE_CMR_ENABLED=false for an emergency frontend rollback.
  loginEnabled: CMR_LOGIN_ENABLED,
  capabilities: Object.freeze({
    attendance: true,
    semesters: true,
    marks: true,
    attendanceHistory: false,
    streak: false,
    facultyContacts: false,
    grades: false,
    calendar: false,
    notices: false,
    studyTools: false,
    friendCircle: true,
    arcade: true,
    pushNotifications: false,
    googleLinking: false,
  }),
})
