// A computer-width screen (900 px and up), where small choices open beside their control instead of as a sheet.
import { useEffect, useState } from "react";

const WIDE = "(min-width: 900px)";
export function useWide() {
  const [wide, setWide] = useState(() => typeof matchMedia !== "undefined" && matchMedia(WIDE).matches);
  useEffect(() => {
    const m = matchMedia(WIDE), on = () => setWide(m.matches);
    m.addEventListener("change", on); return () => m.removeEventListener("change", on);
  }, []);
  return wide;
}
