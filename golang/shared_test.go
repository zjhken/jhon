package jhon

import (
	"encoding/json"
	"os"
	"reflect"
	"testing"
)

func TestSharedParseCorpus(t *testing.T) {
	data, err := os.ReadFile("../tests/parse.json")
	if err != nil {
		t.Fatal(err)
	}
	var cases []struct {
		ID      string
		Input   string
		Value   any
		Error   bool
		Compact *string
		Pretty  *string
	}
	if err := json.Unmarshal(data, &cases); err != nil {
		t.Fatal(err)
	}
	if len(cases) == 0 {
		t.Fatal("empty corpus")
	}
	for _, item := range cases {
		t.Run(item.ID, func(t *testing.T) {
			actual, err := Parse(item.Input)
			if item.Error {
				if err == nil {
					t.Fatalf("expected rejection, got %#v", actual)
				}
				return
			}
			if err != nil {
				t.Fatal(err)
			}
			if item.Compact != nil && Serialize(actual) != *item.Compact {
				t.Errorf("compact output: got %q, want %q", Serialize(actual), *item.Compact)
			}
			if item.Pretty != nil && SerializePretty(actual, "  ") != *item.Pretty {
				t.Errorf("pretty output: got %q, want %q", SerializePretty(actual, "  "), *item.Pretty)
			}
			data, err := json.Marshal(actual)
			if err != nil {
				t.Fatal(err)
			}
			var normalized any
			if err := json.Unmarshal(data, &normalized); err != nil {
				t.Fatal(err)
			}
			if !reflect.DeepEqual(item.Value, normalized) {
				t.Fatalf("expected %#v, got %#v", item.Value, normalized)
			}
		})
	}
}
