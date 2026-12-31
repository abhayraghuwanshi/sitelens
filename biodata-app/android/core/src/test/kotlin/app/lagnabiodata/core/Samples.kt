package app.lagnabiodata.core

import java.io.File

val today = SimpleDate(2026, 12, 31)
val bundled: AppConfig = ConfigParser.parse(File(System.getProperty("bundledConfig")).readText())!!
const val ID = "3f0e8a52-6c0c-4d1c-9a51-0d2f4c1b7a10"
const val ID2 = "9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d"

fun sample(vararg extra: Pair<String, String>) = Biodata(
    id = ID, templateId = "paithani",
    values = mapOf(
        "fullName" to "स्नेहा पाटील", "birthDate" to "1999-04-05", "birthTime" to "06:30", "rashi" to "mesh",
        "education" to "B.E.", "fatherName" to "राजेश पाटील", "address" to "कोथरूड, पुणे", "phone" to "98220 12345",
    ) + extra,
)
