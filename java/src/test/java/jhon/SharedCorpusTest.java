package jhon;

import com.google.gson.Gson;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import io.github.zjhken.Jhon;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.stream.Stream;
import org.junit.jupiter.api.DynamicTest;
import org.junit.jupiter.api.TestFactory;
import static org.junit.jupiter.api.Assertions.*;

class SharedCorpusTest {
    @TestFactory
    Stream<DynamicTest> sharedParseCorpus() throws Exception {
        var data = Files.readString(Path.of("../tests/parse.json"));
        var cases = JsonParser.parseString(data).getAsJsonArray();
        assertFalse(cases.isEmpty());
        var gson = new Gson().newBuilder().serializeNulls().create();
        return cases.asList().stream().map(element -> {
            JsonObject fixture = element.getAsJsonObject();
            String input = fixture.get("input").getAsString();
            return DynamicTest.dynamicTest(fixture.get("id").getAsString(), () -> {
                if (fixture.has("error")) {
                    assertThrows(Jhon.JhonParseException.class, () -> Jhon.parse(input));
                } else {
                    Object value = Jhon.parse(input);
                    assertEquals(fixture.get("value"), gson.toJsonTree(value));
                    if (fixture.has("compact"))
                        assertEquals(fixture.get("compact").getAsString(), Jhon.serialize(value));
                    if (fixture.has("pretty"))
                        assertEquals(fixture.get("pretty").getAsString(), Jhon.serializePretty(value, "  "));
                }
            });
        });
    }
}
