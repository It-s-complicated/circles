import { Router } from './router.ts'
import './style.css'

export default function App() {
  return <Router>{(props) => <>{props.children}</>}</Router>
}
