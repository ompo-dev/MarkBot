import {test,expect} from "bun:test";
import {SecurityAlerts} from "../services/security-alerts";
test("security alerts are windowed, aggregate only, and clear after recovery",()=>{
 let now=0;const a=new SecurityAlerts(()=>now);
 const c={rateLimited:101,rejectedAuth:32,bodyRejected:10,crossOrigin:11,cooldownActivated:3,distributed:{denied:0,unavailable:1}};
 expect(a.sample(c).signals).toEqual([]);
 now+=60000;expect(a.sample(c).signals).toEqual(["AUTH_FAILURE_SPIKE","ADMISSION_PRESSURE","INVALID_INPUT_SPIKE","AUTH_COOLDOWN_PRESSURE","ADMISSION_DEPENDENCY_UNAVAILABLE"]);
 now+=60000;expect(a.sample(c).signals).toEqual([]);
});
