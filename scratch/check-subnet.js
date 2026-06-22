async function run() {
  const targetIp = '2406:da12:1f1:f800:7b97:186f:bb30:3c1b';
  console.log("Parsing target IP...");
  
  // Convert IPv6 to BigInt for bitwise comparison
  const targetBigInt = ipToBigInt(targetIp);
  
  console.log("Fetching AWS IP ranges...");
  const res = await fetch('https://ip-ranges.amazonaws.com/ip-ranges.json');
  const data = await res.json();
  
  console.log("Matching subnets...");
  const matches = [];
  for (const item of data.ipv6_prefixes) {
    const [prefix, lengthStr] = item.ipv6_prefix.split('/');
    const length = parseInt(lengthStr, 10);
    const prefixBigInt = ipToBigInt(prefix);
    
    // Mask both by the subnet length
    const mask = (1n << 128n) - (1n << (128n - BigInt(length)));
    if ((targetBigInt & mask) === (prefixBigInt & mask)) {
      matches.push(item);
    }
  }
  
  console.log(`Found ${matches.length} matching subnets:`);
  for (const m of matches) {
    console.log(`Region: ${m.region} | Subnet: ${m.ipv6_prefix} | Service: ${m.service}`);
  }
}

function ipToBigInt(ip) {
  // Expand :: if present
  let fullIp = ip;
  if (ip.includes('::')) {
    const parts = ip.split('::');
    const left = parts[0].split(':').filter(Boolean);
    const right = parts[1].split(':').filter(Boolean);
    const missing = 8 - (left.length + right.length);
    const middle = Array(missing).fill('0');
    fullIp = [...left, ...middle, ...right].join(':');
  }
  
  const blocks = fullIp.split(':').map(hex => parseInt(hex, 16));
  let result = 0n;
  for (const block of blocks) {
    result = (result << 16n) + BigInt(block);
  }
  return result;
}

run().catch(console.error);
