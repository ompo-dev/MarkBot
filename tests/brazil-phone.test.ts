import {expect,test} from "bun:test";
import {BrazilPhone,formatBrazilPhoneInput,verifiedBrazilPhone} from "../packages/domain/brazil-phone";
test("Brazilian phone input normalizes DDD, +55, mobile and landline",()=>{
 for(const input of ["51999990000","(51) 99999-0000","+55 (51) 99999-0000","5551999990000"])expect(BrazilPhone.parse(input)).toBe("5551999990000");
 expect(BrazilPhone.parse("55999990000")).toBe("5555999990000");
 expect(BrazilPhone.parse("+55 (51) 3333-0000")).toBe("555133330000");
 expect(formatBrazilPhoneInput("")).toBe("+55");
 expect(formatBrazilPhoneInput("+5551")).toBe("+55 (51");
 expect(formatBrazilPhoneInput("51999990000")).toBe("+55 (51) 99999-0000");
 expect(formatBrazilPhoneInput("555133330000")).toBe("+55 (51) 3333-0000");
 expect(formatBrazilPhoneInput("+1 202 555 0100")).toBe("+1 202 555 0100");
});
test("Brazilian phone rejects incomplete, foreign, invalid DDD and malformed numbers",()=>{
 for(const input of ["+55","+55 (51) 999","00999990000","+44 7700 900123","5510999990000","555187650000","55519999900000","51abc999990000"])expect(BrazilPhone.safeParse(input).success).toBe(false);
});
test("verified legacy mobile identity uses ninth digit; LID is not a telephone",()=>{
 expect(verifiedBrazilPhone("555187651234:3@s.whatsapp.net")).toBe("5551987651234");
 expect(verifiedBrazilPhone("5551987651234@s.whatsapp.net")).toBe("5551987651234");
 expect(verifiedBrazilPhone("555133330000@s.whatsapp.net")).toBe("555133330000");
 expect(verifiedBrazilPhone("5551987651234@lid")).toBeNull();
});
