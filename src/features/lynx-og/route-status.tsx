import {Component,type ReactNode} from 'react'
import {Link} from 'react-router-dom'
import {AlertCircle,Loader2} from 'lucide-react'
import {reloadForMissingPageFile} from './page-file-reload'

export function OgRouteLoading(){
 return <section className="og-route-status" role="status" aria-live="polite">
  <span className="og-route-status-icon"><Loader2 size={23} className="og-route-spinner" aria-hidden="true"/></span>
  <p className="og-route-status-kicker">LYNX / WORKSPACE</p><h2>Preparing your workspace</h2>
  <p>Loading the selected tools.</p>
 </section>
}
type BoundaryProps={path:string;children:ReactNode}
type BoundaryState={path:string;failed:boolean;reloading?:boolean}
/** Keep the navigation shell mounted when a deferred module or view fails.
 * Changing destinations clears the error, not authorization or session state. */
export class OgRouteBoundary extends Component<BoundaryProps,BoundaryState>{
 state:BoundaryState={path:this.props.path,failed:false}
 static getDerivedStateFromError(){return {failed:true}}
 static getDerivedStateFromProps(props:BoundaryProps,state:BoundaryState){
  return props.path!==state.path?{path:props.path,failed:false,reloading:false}:null
 }
 componentDidCatch(error:Error){
  if(reloadForMissingPageFile(error))this.setState({reloading:true})
 }
 render(){
  if(!this.state.failed)return this.props.children
  if(this.state.reloading)return <OgRouteLoading/>
  return <section className="og-route-status" role="alert">
   <span className="og-route-status-icon"><AlertCircle size={23} aria-hidden="true"/></span>
   <p className="og-route-status-kicker">LYNX / WORKSPACE</p><h2>Workspace unavailable</h2>
   <p>The selected view could not be loaded. Your current access permissions have not changed.</p>
   <div className="og-route-status-actions"><button type="button" onClick={()=>window.location.reload()}>Reload page</button><Link to="/story/workspace">My workspace</Link></div>
  </section>
 }
}
