from colleges.contracts import CollegeCapabilities, CollegeDefinition


# The adapter is complete enough for backend canary use, but the release flag
# defaults off so no public request can select CMR accidentally.
DEFINITION = CollegeDefinition(
    college_id="cmr",
    display_name="CMR Engineering College",
    brand_label="A75 XCMR",
    login_label="Registered mobile number",
    login_enabled=True,
    release_env="CMR_ENABLED",
    capabilities=CollegeCapabilities(
        attendance=True,
        semesters=True,
        marks=True,
        attendance_history=False,
        streak=False,
        faculty_contacts=False,
        grades=False,
        calendar=False,
        notices=False,
        study_tools=False,
        friend_circle=True,
        arcade=True,
        push_notifications=False,
        google_linking=False,
    ),
)
