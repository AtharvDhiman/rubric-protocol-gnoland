import { verifyMainnet } from "../web/lib/server/mainnet-upload.mjs";

if (import.meta.main) {
  try {
    const report = await verifyMainnet();
    console.log(JSON.stringify(report, null, 2));
    if (!report.callable) process.exitCode = 2;
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
