package app.lagnabiodata.core

/** Made-up details that fill the design previews until the person has typed their own. */
object Sample {
    private val mr = mapOf(
        "fullName" to "सायली पाटील", "birthDate" to "1999-04-05", "birthTime" to "06:30", "birthPlace" to "सातारा",
        "height" to "५ फूट ४ इंच", "education" to "बी.ई. (संगणक)", "job" to "सॉफ्टवेअर अभियंता, पुणे", "rashi" to "mesh",
        "nakshatra" to "ashwini", "gan" to "dev", "nadi" to "adya", "fatherName" to "सुरेश पाटील",
        "motherName" to "मीना पाटील", "siblings" to "एक भाऊ", "nativePlace" to "वाई, जि. सातारा",
    )

    fun biodata(templateId: String) = Biodata(id = "sample", templateId = templateId, values = mr)

    /** The person's own details once there is a name, otherwise the sample. */
    fun orOwn(own: Biodata?, templateId: String): Biodata =
        own?.takeIf { it.fullName.isNotEmpty() }?.copy(templateId = templateId) ?: biodata(templateId)
}
