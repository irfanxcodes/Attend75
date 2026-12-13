from colleges.contracts import CollegeCapabilities, CollegeDefinition


DEFINITION = CollegeDefinition(
    college_id="icfai",
    display_name="ICFAI / IBS",
    brand_label="A75 XIF",
    login_label="Roll number",
    login_enabled=True,
    capabilities=CollegeCapabilities(
        attendance=True,
        semesters=True,
        marks=True,
        attendance_history=True,
        streak=True,
        faculty_contacts=True,
        grades=True,
        calendar=True,
        notices=True,
        study_tools=True,
        friend_circle=True,
        arcade=True,
        push_notifications=True,
        google_linking=True,
    ),
)
