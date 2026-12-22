// Thai strings shared by the redesigned admin pages (one dictionary per
// feature; adding English later only adds a file).

export const common = {
    unsavedTitle: 'ออกจากหน้านี้โดยไม่บันทึก',
    unsavedWarning: 'สิ่งที่แก้ไว้ในหน้านี้จะหายไป',
    unsavedStay: 'อยู่ต่อ',
    unsavedLeave: 'ออกโดยไม่บันทึก',

    multiRemove: (label) => `เอา ${label} ออก`,
    multiEmpty: 'ไม่มีตัวเลือก',
    multiNoMatch: 'ไม่พบรายการที่ตรงกัน',
    multiPlaceholder: 'เลือก',
    multiSelected: (n) => `เลือกแล้ว ${n} รายการ`,
};
