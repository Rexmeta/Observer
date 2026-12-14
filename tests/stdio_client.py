import sys, tempfile, asyncio
from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client


async def main():
    with tempfile.TemporaryDirectory() as tmp:
        opts = StdioServerParameters(
            command=sys.executable,
            args=["tools_mcp.py"],
            env={"MCP": "stdio", "OBSERVER_DATA": tmp},
        )
        async with stdio_client(opts) as (r, w):
            async with ClientSession(r, w) as client:
                await client.initialize()
                tools = (await client.list_tools()).tools
                assert len(tools) == 7
                result = await client.call_tool("list_sessions", {})
                assert not result.isError
                print("stdio PASS")


asyncio.run(main())
