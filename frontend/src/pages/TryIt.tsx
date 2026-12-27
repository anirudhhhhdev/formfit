import { Link } from "react-router-dom";
import { Logo } from "../components/Shell";
import Upload from "./Upload";

/** Upload mode without an account: runs on the bundled sample clip and saves nothing. */
export default function TryIt() {
  return (
    <div className="landing">
      <header className="landing-top">
        <Link to="/" aria-label="FormFit home"><Logo /></Link>
        <nav aria-label="Account"><Link to="/login?new">Sign up</Link> <Link to="/login">Sign in</Link></nav>
      </header>
      <main><Upload guest /></main>
    </div>
  );
}
