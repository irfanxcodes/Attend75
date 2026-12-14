// Fonts for the Study Deck and Notebook subject themes. Loaded only on the subject page,
// the same way the arcade games load their own fonts.
const HREF =
  'https://fonts.googleapis.com/css2?family=Caveat:wght@500;700&family=Fraunces:ital,opsz,wght@0,9..144,400..700;1,9..144,300..500&family=Instrument+Serif:ital@0;1&family=JetBrains+Mono:wght@500;600&display=swap'

export default function ThemeFonts() {
  return (
    <>
      <link rel="preconnect" href="https://fonts.googleapis.com" />
      <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
      <link rel="stylesheet" href={HREF} />
    </>
  )
}
