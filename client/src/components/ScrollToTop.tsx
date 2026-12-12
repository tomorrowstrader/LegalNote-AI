import { useEffect } from "react";
import { useLocation } from "wouter";

export default function ScrollToTop() {
  const [location] = useLocation();

  useEffect(() => {
    window.scrollTo(0, 0);
    // Signed-in pages scroll inside <main> so the top bar stays put.
    document.getElementById("app-scroll")?.scrollTo(0, 0);
  }, [location]);

  return null;
}
